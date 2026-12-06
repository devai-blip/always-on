import os from 'node:os';
import http from 'node:http';
import path from 'node:path';
import { createReadStream } from 'node:fs';
import { mkdir, stat } from 'node:fs/promises';
import { LocalStore, S3Store, SupabaseBackend, type Backend, type OutputStore } from './backend.js';
import { contentTypeFor } from './media.js';
import { processJob } from './process.js';

const env = process.env;
const workerId = env.WORKER_ID || `${os.hostname()}-${process.pid}`;
const pollMs = Number(env.POLL_INTERVAL_MS ?? 5000);
const workDir = env.WORK_DIR ?? os.tmpdir();
let stopping = false;

const log = (msg: string) => console.log(`${new Date().toISOString()} [${workerId}] ${msg}`);

export async function runLoop(backend: Backend, store: OutputStore) {
  await mkdir(workDir, { recursive: true });
  log(`started, polling every ${pollMs} ms, output: ${store.baseUrl() ?? 'Supabase video-hls'}`);
  while (!stopping) {
    let job;
    try { job = await backend.claim(workerId); } catch (err) { log(`claim error: ${(err as Error).message}`); }
    if (!job) {
      // DRAIN=true: process what is queued, then exit (for scheduled runners such as GitHub Actions)
      if (env.DRAIN === 'true') break;
      await new Promise((r) => setTimeout(r, pollMs));
      continue;
    }
    const t0 = Date.now();
    log(`job ${job.job_id} media ${job.media_id} attempt ${job.attempts}`);
    try {
      const result = await processJob(job, backend, store, {
        workDir,
        maxDurationSeconds: Number(env.MAX_DURATION_SECONDS ?? 10800),
        maxRung: Number(env.MAX_RUNG ?? 1080),
        keepSource: (env.KEEP_SOURCE ?? 'false') === 'true',
        log: (m) => log(`  ${m}`),
      });
      await backend.complete(job.job_id, result);
      log(`job ${job.job_id} done in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    } catch (err) {
      const e = err as Error & { permanent?: boolean };
      log(`job ${job.job_id} failed${e.permanent ? ' (permanent)' : ''}: ${e.message}`);
      await backend.fail(job.job_id, e.message, !!e.permanent).catch((x) => log(`fail() error: ${x}`));
    }
  }
  log('stopped');
}

/** OUTPUT_STORAGE=supabase (default, 1 GB free) | s3 (B2/R2/MinIO) | local (served by this worker on PORT). */
export function outputFromEnv(supabase: SupabaseBackend): OutputStore {
  switch (env.OUTPUT_STORAGE ?? 'supabase') {
    case 's3':
      return new S3Store({
        endpoint: env.S3_ENDPOINT ?? '', region: env.S3_REGION ?? 'auto', bucket: env.S3_BUCKET ?? '',
        accessKey: env.S3_ACCESS_KEY ?? '', secretKey: env.S3_SECRET_KEY ?? '', publicBaseUrl: env.S3_PUBLIC_BASE_URL ?? '',
      });
    case 'local': {
      const root = env.LOCAL_OUTPUT_DIR ?? '/data/hls';
      serveStatic(root, Number(env.PORT ?? 8080));
      return new LocalStore(root, env.PUBLIC_BASE_URL ?? `http://localhost:${env.PORT ?? 8080}`);
    }
    default:
      return supabase;
  }
}

/** Minimal static file server with CORS + range support, for OUTPUT_STORAGE=local. */
export function serveStatic(root: string, port: number): http.Server {
  const base = path.resolve(root);
  return http.createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Range');
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
    const rel = decodeURIComponent((req.url ?? '/').split('?')[0]);
    const file = path.resolve(base, '.' + rel);
    if (!file.startsWith(base + path.sep)) { res.writeHead(403); res.end(); return; }
    try {
      const st = await stat(file);
      if (!st.isFile()) throw new Error();
      res.setHeader('Content-Type', contentTypeFor(file));
      res.setHeader('Cache-Control', file.endsWith('master.m3u8') ? 'max-age=60' : 'max-age=31536000, immutable');
      const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? '');
      if (range) {
        const start = Number(range[1]);
        const end = range[2] ? Math.min(Number(range[2]), st.size - 1) : st.size - 1;
        res.writeHead(206, { 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Content-Length': end - start + 1 });
        createReadStream(file, { start, end }).pipe(res);
      } else {
        res.writeHead(200, { 'Content-Length': st.size });
        createReadStream(file).pipe(res);
      }
    } catch { res.writeHead(404); res.end(); }
  }).listen(port, () => log(`serving ${base} on :${port}`));
}

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => { log(`${sig}: finishing current job, then exiting`); stopping = true; });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const supabase = new SupabaseBackend(env.SUPABASE_URL ?? '', env.SUPABASE_SERVICE_ROLE_KEY ?? '');
  runLoop(supabase, outputFromEnv(supabase)).catch((err) => { console.error(err); process.exit(1); });
}
