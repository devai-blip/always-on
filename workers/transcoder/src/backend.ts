import { createHash, createHmac } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { copyFile, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export interface Job {
  job_id: string;
  media_id: string;
  owner_id: string;
  source_path: string;
  attempts: number;
  mime: string | null;
  parts?: number;
  edit?: unknown;
  custom_poster_path?: string | null;
}

export interface Completion {
  hlsPath: string;
  posterPath: string;
  durationMs: number;
  width: number;
  height: number;
  renditions: unknown[];
  baseUrl: string | null;
  phash: string | null;
}

/** Job queue + source files. */
export interface Backend {
  claim(workerId: string): Promise<Job | null>;
  complete(jobId: string, c: Completion): Promise<void>;
  fail(jobId: string, error: string, permanent: boolean): Promise<void>;
  /** Downloads the source; multi-part uploads are joined back into one file. */
  downloadSource(job: Job, dest: string): Promise<void>;
  deleteSource(job: Job): Promise<void>;
  blockedHashes(): Promise<string[]>;
  flagAbuse(job: Job, hash: string): Promise<void>;
}

/** Where HLS output goes. Supabase Storage by default; any S3 bucket or a local folder also work. */
export interface OutputStore {
  upload(localFile: string, objectPath: string, contentType: string, immutable: boolean): Promise<void>;
  /** Public base URL if it is not the Supabase `video-hls` bucket. */
  baseUrl(): string | null;
}

export const partName = (sourcePath: string, parts: number, i: number) =>
  parts <= 1 ? sourcePath : `${sourcePath}.part-${String(i).padStart(5, '0')}`;

// ---------------------------------------------------------------- Supabase

export class SupabaseBackend implements Backend, OutputStore {
  constructor(private url: string, private serviceKey: string) {
    if (!url || !serviceKey) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required');
    this.url = url.replace(/\/$/, '');
  }

  private headers(extra: Record<string, string> = {}) {
    return { apikey: this.serviceKey, Authorization: `Bearer ${this.serviceKey}`, ...extra };
  }

  private async rest<T>(pathAndQuery: string, init: RequestInit = {}): Promise<T> {
    const res = await fetch(`${this.url}${pathAndQuery}`, {
      ...init, headers: this.headers({ 'Content-Type': 'application/json', ...(init.headers as Record<string, string>) }),
    });
    if (!res.ok) throw new Error(`${pathAndQuery} failed: ${res.status} ${await res.text()}`);
    const text = await res.text();
    return (text ? JSON.parse(text) : null) as T;
  }
  private rpc<T>(fn: string, body: unknown) { return this.rest<T>(`/rest/v1/rpc/${fn}`, { method: 'POST', body: JSON.stringify(body) }); }

  async claim(workerId: string): Promise<Job | null> {
    const rows = await this.rpc<Job[]>('claim_transcode_job', { p_worker: workerId });
    return rows?.[0] ?? null;
  }

  async complete(jobId: string, c: Completion) {
    await this.rpc('complete_transcode_job', {
      p_job_id: jobId, p_hls_path: c.hlsPath, p_poster_path: c.posterPath, p_duration_ms: c.durationMs,
      p_width: c.width, p_height: c.height, p_renditions: c.renditions, p_base_url: c.baseUrl, p_phash: c.phash,
    });
  }

  async fail(jobId: string, error: string, permanent: boolean) {
    await this.rpc('fail_transcode_job', { p_job_id: jobId, p_error: error, p_permanent: permanent });
  }

  async downloadSource(job: Job, dest: string) {
    await mkdir(path.dirname(dest), { recursive: true });
    const parts = job.parts ?? 1;
    const out = createWriteStream(dest);
    try {
      for (let i = 1; i <= parts; i++) {
        const name = partName(job.source_path, parts, i);
        const res = await fetch(`${this.url}/storage/v1/object/authenticated/video-src/${encodeURI(name)}`, { headers: this.headers() });
        if (!res.ok || !res.body) throw new Error(`download ${name} failed: ${res.status}`);
        await pipeline(Readable.fromWeb(res.body as never), out, { end: false });
      }
    } finally {
      await new Promise<void>((r) => out.end(r));
    }
  }

  async deleteSource(job: Job) {
    const parts = job.parts ?? 1;
    const prefixes = Array.from({ length: parts }, (_, i) => partName(job.source_path, parts, i + 1));
    await fetch(`${this.url}/storage/v1/object/video-src`, {
      method: 'DELETE', headers: this.headers({ 'Content-Type': 'application/json' }), body: JSON.stringify({ prefixes }),
    });
  }

  async blockedHashes(): Promise<string[]> {
    const rows = await this.rest<{ hash: string }[]>('/rest/v1/image_hash_blocklist?select=hash');
    return rows.map((r) => r.hash);
  }

  async flagAbuse(job: Job, hash: string) {
    await this.rest('/rest/v1/reports', {
      method: 'POST',
      body: JSON.stringify({ reporter_id: job.owner_id, target_type: 'user', target_id: job.owner_id, target_user_id: job.owner_id,
        reason: 'child_safety', details: `automatic: upload ${job.media_id} matched blocklist hash ${hash}` }),
    });
  }

  async upload(localFile: string, objectPath: string, contentType: string, immutable: boolean) {
    const body = await readFile(localFile);
    for (let attempt = 1; ; attempt++) {
      const res = await fetch(`${this.url}/storage/v1/object/video-hls/${encodeURI(objectPath)}`, {
        method: 'POST',
        headers: this.headers({ 'Content-Type': contentType, 'x-upsert': 'true',
          'cache-control': immutable ? 'max-age=31536000, immutable' : 'max-age=60' }),
        body,
      });
      if (res.ok) return;
      if (attempt >= 3) throw new Error(`upload ${objectPath} failed: ${res.status} ${await res.text()}`);
      await new Promise((r) => setTimeout(r, 500 * attempt));
    }
  }

  baseUrl() { return null; }
}

// ---------------------------------------------------------------- any S3-compatible bucket
// Backblaze B2 (10 GB free, no card), Cloudflare R2, MinIO on a Raspberry Pi, AWS S3.

export class S3Store implements OutputStore {
  constructor(private opts: { endpoint: string; region: string; bucket: string; accessKey: string; secretKey: string; publicBaseUrl: string }) {}

  async upload(localFile: string, objectPath: string, contentType: string, immutable: boolean) {
    const body = await readFile(localFile);
    const url = new URL(`${this.opts.endpoint.replace(/\/$/, '')}/${this.opts.bucket}/${objectPath.split('/').map(encodeURIComponent).join('/')}`);
    const headers = signV4({
      method: 'PUT', url, region: this.opts.region, service: 's3', accessKey: this.opts.accessKey, secretKey: this.opts.secretKey,
      headers: { 'content-type': contentType, 'cache-control': immutable ? 'max-age=31536000, immutable' : 'max-age=60' },
      payloadHash: createHash('sha256').update(body).digest('hex'),
    });
    for (let attempt = 1; ; attempt++) {
      const res = await fetch(url, { method: 'PUT', headers, body });
      if (res.ok) return;
      if (attempt >= 3) throw new Error(`s3 put ${objectPath} failed: ${res.status} ${await res.text()}`);
      await new Promise((r) => setTimeout(r, 500 * attempt));
    }
  }

  baseUrl() { return this.opts.publicBaseUrl.replace(/\/$/, ''); }
}

/** AWS Signature Version 4 (header auth). Returns the headers to send. */
export function signV4(a: {
  method: string; url: URL; region: string; service: string; accessKey: string; secretKey: string;
  headers: Record<string, string>; payloadHash: string; now?: Date;
}): Record<string, string> {
  const now = a.now ?? new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const day = amzDate.slice(0, 8);
  const headers: Record<string, string> = { ...Object.fromEntries(Object.entries(a.headers).map(([k, v]) => [k.toLowerCase(), v.trim()])),
    host: a.url.host, 'x-amz-date': amzDate, 'x-amz-content-sha256': a.payloadHash };
  const names = Object.keys(headers).sort();
  const query = [...a.url.searchParams.entries()].sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0))
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
  const canonical = [a.method, a.url.pathname, query, names.map((n) => `${n}:${headers[n]}\n`).join(''), names.join(';'), a.payloadHash].join('\n');
  const scope = `${day}/${a.region}/${a.service}/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, createHash('sha256').update(canonical).digest('hex')].join('\n');
  const hmac = (k: Buffer | string, d: string) => createHmac('sha256', k).update(d).digest();
  const key = hmac(hmac(hmac(hmac(`AWS4${a.secretKey}`, day), a.region), a.service), 'aws4_request');
  const signature = createHmac('sha256', key).update(toSign).digest('hex');
  return { ...headers, authorization: `AWS4-HMAC-SHA256 Credential=${a.accessKey}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}` };
}

// ---------------------------------------------------------------- local folder (served by the worker itself)

export class LocalStore implements OutputStore {
  constructor(private root: string, private publicBaseUrl: string | null = null) {}
  async upload(localFile: string, objectPath: string) {
    const dest = path.join(this.root, objectPath);
    await mkdir(path.dirname(dest), { recursive: true });
    await copyFile(localFile, dest);
  }
  baseUrl() { return this.publicBaseUrl?.replace(/\/$/, '') ?? null; }
}

// ---------------------------------------------------------------- local queue (tests, offline dev)

export class LocalBackend implements Backend {
  readonly completed = new Map<string, Completion>();
  readonly failed = new Map<string, { error: string; permanent: boolean }>();
  readonly flagged: string[] = [];
  constructor(private srcRoot: string, private queue: Job[] = [], private blocked: string[] = []) {}
  async claim() { return this.queue.shift() ?? null; }
  async complete(jobId: string, c: Completion) { this.completed.set(jobId, c); }
  async fail(jobId: string, error: string, permanent: boolean) { this.failed.set(jobId, { error, permanent }); }
  async downloadSource(job: Job, dest: string) {
    await mkdir(path.dirname(dest), { recursive: true });
    const parts = job.parts ?? 1;
    if (parts === 1) { await copyFile(path.join(this.srcRoot, job.source_path), dest); return; }
    const out = createWriteStream(dest);
    for (let i = 1; i <= parts; i++) out.write(await readFile(path.join(this.srcRoot, partName(job.source_path, parts, i))));
    await new Promise<void>((r) => out.end(r));
  }
  async deleteSource() {}
  async blockedHashes() { return this.blocked; }
  async flagAbuse(job: Job, hash: string) { this.flagged.push(`${job.media_id}:${hash}`); }
}
