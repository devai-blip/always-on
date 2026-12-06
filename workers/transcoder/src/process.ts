import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Backend, Completion, Job, OutputStore } from './backend.js';
import {
  PermanentError, computeLadder, contentTypeFor, extractPoster, frameDHash, hammingHex, listFiles, parseEdit, probe,
  transcodeToHls, type EditPlan,
} from './media.js';

export interface ProcessOptions {
  workDir?: string;
  maxDurationSeconds?: number;
  maxPixels?: number;
  /** Highest rung to produce (720 saves ~45% storage on free plans). */
  maxRung?: number;
  keepSource?: boolean;
  log?: (msg: string) => void;
}

/** One job: download (and join) source -> probe -> abuse check -> edits + HLS ladder + poster -> upload. */
export async function processJob(job: Job, backend: Backend, store: OutputStore, opts: ProcessOptions = {}): Promise<Completion> {
  const log = opts.log ?? (() => {});
  const maxDuration = opts.maxDurationSeconds ?? 3 * 3600;
  const maxPixels = opts.maxPixels ?? 4096 * 4096;
  const dir = await mkdtemp(path.join(opts.workDir ?? os.tmpdir(), `ao-${job.media_id}-`));
  try {
    const src = path.join(dir, 'source');
    log(`download ${job.source_path} (${job.parts ?? 1} part${(job.parts ?? 1) > 1 ? 's' : ''})`);
    await backend.downloadSource(job, src);

    const info = await probe(src);
    log(`probe ${info.width}x${info.height} ${info.fps.toFixed(2)}fps ${(info.durationMs / 1000).toFixed(1)}s audio=${info.hasAudio}`);
    if (info.durationMs <= 0) throw new PermanentError('video has no duration');
    if (info.durationMs > maxDuration * 1000) throw new PermanentError(`video longer than ${maxDuration}s`);
    if (info.width * info.height > maxPixels) throw new PermanentError('resolution too large');

    // known-abuse check on three frames
    const blocked = await backend.blockedHashes();
    let phash: string | null = null;
    for (const at of [0.1, 0.5, 0.9].map((f) => Math.floor(info.durationMs * f))) {
      const h = await frameDHash(src, at).catch(() => null);
      if (!h) continue;
      phash ??= h;
      if (blocked.some((b) => hammingHex(b, h) <= 6)) {
        await backend.flagAbuse(job, h).catch(() => {});
        throw new PermanentError('upload refused by safety check');
      }
    }

    const e = parseEdit(job.edit, info.durationMs);
    const overlays = await Promise.all(e.texts.map(async (t, i) => {
      const file = path.join(dir, `text${i}.txt`);
      await writeFile(file, t.text, 'utf8');
      return { file, x: t.x, y: t.y, size: t.size, color: t.color, box: t.box };
    }));
    const edit: EditPlan = {
      trimStartMs: e.trimStartMs || undefined,
      trimEndMs: e.trimEndMs < info.durationMs ? e.trimEndMs : undefined,
      overlays, muted: e.muted,
    };
    const durationMs = e.trimEndMs - e.trimStartMs;

    const rungs = computeLadder(info, opts.maxRung ?? 1080);
    const out = path.join(dir, 'hls');
    log(`transcode ${rungs.map((r) => r.name).join(', ')}${overlays.length ? ` + ${overlays.length} text` : ''}${edit.trimStartMs || edit.trimEndMs ? ' trimmed' : ''}`);
    await transcodeToHls(src, out, rungs, info.hasAudio, durationMs, edit);
    await extractPoster(src, path.join(out, 'poster.jpg'), info.durationMs, 720, e.posterMs ?? e.trimStartMs + Math.min(1000, durationMs / 2));

    const prefix = `${job.owner_id}/${job.media_id}`;
    const files = await listFiles(out);
    if (!files.includes('master.m3u8')) throw new Error('ffmpeg produced no master playlist');
    log(`upload ${files.length} files`);
    // segments and variant playlists first (5 in parallel), master playlist strictly last
    const upload = (f: string) => store.upload(path.join(out, f), `${prefix}/${f}`, contentTypeFor(f), f !== 'master.m3u8');
    const queue = files.filter((f) => f !== 'master.m3u8');
    await Promise.all(Array.from({ length: 5 }, async () => {
      for (let f = queue.shift(); f; f = queue.shift()) await upload(f);
    }));
    await upload('master.m3u8');

    if (!opts.keepSource) await backend.deleteSource(job).catch(() => {});
    const audio = info.hasAudio && !e.muted;
    return {
      hlsPath: `${prefix}/master.m3u8`,
      posterPath: `${prefix}/poster.jpg`,
      durationMs,
      width: info.width,
      height: info.height,
      baseUrl: store.baseUrl(),
      phash,
      renditions: rungs.map((r) => ({
        name: r.name, width: r.width, height: r.height, bitrate: (r.videoKbps + (audio ? r.audioKbps : 0)) * 1000,
        playlist: `${prefix}/${r.name}/index.m3u8`,
      })),
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
