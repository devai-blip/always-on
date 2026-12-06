import { spawn } from 'node:child_process';
import { mkdir, readdir, stat } from 'node:fs/promises';
import path from 'node:path';

// ---------------------------------------------------------------- probe

export interface ProbeResult {
  width: number;          // display width (after rotation)
  height: number;         // display height (after rotation)
  durationMs: number;
  fps: number;
  hasAudio: boolean;
  videoCodec: string;
  formatName: string;
}

export class PermanentError extends Error {
  readonly permanent = true;
}

function run(cmd: string, args: string[], timeoutMs: number): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d; if (stdout.length > 5e6) stdout = stdout.slice(-5e6); });
    child.stderr.on('data', (d) => { stderr += d; if (stderr.length > 2e5) stderr = stderr.slice(-2e5); });
    const timer = setTimeout(() => { child.kill('SIGKILL'); }, timeoutMs);
    child.on('error', (err) => { clearTimeout(timer); reject(err); });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(`${cmd} exited ${code ?? signal}: ${stderr.split('\n').filter(Boolean).slice(-3).join(' | ')}`));
    });
  });
}

// Demuxers that can pull in other files or URLs are refused for user uploads.
const FORBIDDEN_FORMATS = /(^|,)(hls|applehttp|concat|ffconcat|image2|tty|sdp|rtp|rtsp|data|lavfi)(,|$)/;

export async function probe(file: string): Promise<ProbeResult> {
  let out: string;
  try {
    ({ stdout: out } = await run('ffprobe', [
      '-v', 'error', '-protocol_whitelist', 'file',
      '-print_format', 'json', '-show_format', '-show_streams', file,
    ], 60_000));
  } catch (err) {
    throw new PermanentError(`not a readable video: ${(err as Error).message}`);
  }
  const j = JSON.parse(out) as {
    format?: { format_name?: string; duration?: string };
    streams?: Array<{
      codec_type?: string; codec_name?: string; width?: number; height?: number; duration?: string;
      avg_frame_rate?: string; r_frame_rate?: string; tags?: { rotate?: string };
      side_data_list?: Array<{ rotation?: number }>;
    }>;
  };
  const formatName = j.format?.format_name ?? '';
  if (FORBIDDEN_FORMATS.test(formatName)) throw new PermanentError(`format not allowed: ${formatName}`);
  const v = j.streams?.find((s) => s.codec_type === 'video' && s.width && s.height);
  if (!v) throw new PermanentError('no video stream');
  const rotation = Math.abs(Number(v.side_data_list?.find((s) => s.rotation !== undefined)?.rotation ?? v.tags?.rotate ?? 0)) % 180;
  const [w, h] = rotation === 90 ? [v.height!, v.width!] : [v.width!, v.height!];
  const rate = (r?: string) => {
    if (!r) return 0;
    const [a, b] = r.split('/').map(Number);
    return b ? a / b : a;
  };
  const fps = rate(v.avg_frame_rate) || rate(v.r_frame_rate) || 30;
  const duration = Number(j.format?.duration ?? v.duration ?? 0);
  return {
    width: w, height: h,
    durationMs: Math.round(duration * 1000),
    fps: Math.min(Math.max(fps, 1), 120),
    hasAudio: !!j.streams?.some((s) => s.codec_type === 'audio'),
    videoCodec: v.codec_name ?? 'unknown',
    formatName,
  };
}

// ---------------------------------------------------------------- ladder

export interface Rung {
  name: string;          // "720p"
  width: number;
  height: number;
  videoKbps: number;
  audioKbps: number;
  fps: number;
}

// Short-side resolution -> bitrates (H.264 main, AAC). Same table for portrait (shorts) and landscape.
const LADDER = [
  { p: 240, v: 400, a: 64 },
  { p: 360, v: 800, a: 96 },
  { p: 480, v: 1400, a: 128 },
  { p: 720, v: 2800, a: 128 },
  { p: 1080, v: 5000, a: 160 },
];

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/** Every rung up to the source's short side; never upscales; always at least the lowest rung. */
export function computeLadder(src: { width: number; height: number; fps: number }, maxRung = 1080): Rung[] {
  const short = Math.min(src.width, src.height);
  const landscape = src.width >= src.height;
  const picks = LADDER.filter((r) => r.p <= short && r.p <= maxRung);
  const chosen = picks.length ? picks : [LADDER[0]];
  return chosen.map((r) => {
    const p = Math.min(r.p, even(short));
    const long = even((Math.max(src.width, src.height) * p) / short);
    const fps = r.p <= 480 ? Math.min(src.fps, 30) : Math.min(src.fps, 60);
    // high frame rate needs more bits
    const fpsFactor = fps > 30 ? 1.5 : 1;
    return {
      name: `${p}p`,
      width: landscape ? long : p,
      height: landscape ? p : long,
      videoKbps: Math.round(r.v * fpsFactor),
      audioKbps: r.a,
      fps: Math.round(fps * 1000) / 1000,
    };
  });
}

// ---------------------------------------------------------------- transcode

export interface TextOverlay { file: string; x: number; y: number; size: number; color: string; box: boolean }
export interface EditPlan { trimStartMs?: number; trimEndMs?: number; overlays?: TextOverlay[]; muted?: boolean; fontFile?: string }

/** User edits from the app, validated: trim range, up to 5 text/emoji overlays, mute. */
export function parseEdit(raw: unknown, durationMs: number): { trimStartMs: number; trimEndMs: number; texts: { text: string; x: number; y: number; size: number; color: string; box: boolean }[]; muted: boolean; posterMs?: number } {
  const e = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  const trimStartMs = clamp(num(e.trimStartMs, 0), 0, Math.max(0, durationMs - 500));
  const trimEndMs = clamp(num(e.trimEndMs, durationMs), trimStartMs + 500, durationMs);
  const texts = (Array.isArray(e.texts) ? e.texts : []).slice(0, 5).flatMap((t) => {
    const o = (t ?? {}) as Record<string, unknown>;
    const text = typeof o.text === 'string' ? o.text.replace(/[\u0000-\u001f]/g, ' ').slice(0, 120) : '';
    if (!text.trim()) return [];
    const color = typeof o.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(o.color) ? o.color : '#FFFFFF';
    return [{ text, x: clamp(num(o.x, 0.5), 0, 1), y: clamp(num(o.y, 0.85), 0, 1), size: clamp(num(o.size, 0.06), 0.02, 0.2), color, box: o.box !== false }];
  });
  const posterMs = typeof e.posterMs === 'number' ? clamp(e.posterMs, 0, durationMs) : undefined;
  return { trimStartMs, trimEndMs, texts, muted: e.muted === true, posterMs };
}

function overlayFilters(edit: EditPlan): string {
  const font = edit.fontFile ?? process.env.FONT_FILE ?? '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';
  return (edit.overlays ?? []).map((o) =>
    `drawtext=fontfile='${font}':textfile='${o.file}':fontcolor=${o.color}:fontsize=h*${o.size.toFixed(3)}` +
    `:x=(w-text_w)*${o.x.toFixed(3)}:y=(h-text_h)*${o.y.toFixed(3)}` +
    (o.box ? ':box=1:boxcolor=black@0.45:boxborderw=12' : ':borderw=2:bordercolor=black@0.7')).join(',');
}

export function buildHlsArgs(input: string, outDir: string, rungs: Rung[], hasAudio: boolean, segmentSeconds = 4, edit: EditPlan = {}): string[] {
  const n = rungs.length;
  const pre = overlayFilters(edit);
  const split = `[0:v]${pre ? pre + ',' : ''}split=${n}${rungs.map((_, i) => `[s${i}]`).join('')}`;
  hasAudio = hasAudio && !edit.muted;
  const scales = rungs.map((r, i) =>
    `[s${i}]fps=${r.fps},scale=${r.width}:${r.height}:flags=lanczos,setsar=1,format=yuv420p[v${i}]`);
  const args = [
    '-hide_banner', '-nostdin', '-y', '-loglevel', 'error',
    '-protocol_whitelist', 'file',
    ...(edit.trimStartMs ? ['-ss', (edit.trimStartMs / 1000).toFixed(3)] : []),
    ...(edit.trimEndMs ? ['-to', (edit.trimEndMs / 1000).toFixed(3)] : []),
    '-i', input,
    '-filter_complex', [split, ...scales].join(';'),
  ];
  rungs.forEach((r, i) => {
    args.push(
      '-map', `[v${i}]`,
      `-c:v:${i}`, 'libx264', `-preset:v:${i}`, 'veryfast', `-profile:v:${i}`, 'main',
      `-b:v:${i}`, `${r.videoKbps}k`, `-maxrate:v:${i}`, `${Math.round(r.videoKbps * 1.07)}k`,
      `-bufsize:v:${i}`, `${Math.round(r.videoKbps * 1.5)}k`,
    );
    if (hasAudio) {
      args.push('-map', '0:a:0', `-c:a:${i}`, 'aac', `-b:a:${i}`, `${r.audioKbps}k`, `-ac:a:${i}`, '2', `-ar:a:${i}`, '48000');
    }
  });
  const streamMap = rungs.map((r, i) => (hasAudio ? `v:${i},a:${i},name:${r.name}` : `v:${i},name:${r.name}`)).join(' ');
  args.push(
    // identical keyframe positions in every rung so players can switch quality at any segment
    '-force_key_frames', `expr:gte(t,n_forced*${segmentSeconds})`, '-sc_threshold', '0',
    '-f', 'hls', '-hls_time', String(segmentSeconds), '-hls_playlist_type', 'vod',
    '-hls_flags', 'independent_segments', '-hls_segment_type', 'mpegts',
    '-hls_segment_filename', path.join(outDir, '%v', 'seg_%05d.ts'),
    '-master_pl_name', 'master.m3u8',
    '-var_stream_map', streamMap,
    path.join(outDir, '%v', 'index.m3u8'),
  );
  return args;
}

export async function transcodeToHls(input: string, outDir: string, rungs: Rung[], hasAudio: boolean, durationMs: number, edit: EditPlan = {}) {
  await mkdir(outDir, { recursive: true });
  for (const r of rungs) await mkdir(path.join(outDir, r.name), { recursive: true });
  // generous timeout: 8x real time, at least 10 minutes
  const timeout = Math.max(10 * 60_000, durationMs * 8);
  await run('ffmpeg', buildHlsArgs(input, outDir, rungs, hasAudio, 4, edit), timeout);
}

/** 64-bit difference hash of one frame (hex), for matching known-abuse hash lists. */
export async function frameDHash(input: string, atMs: number): Promise<string> {
  const { stdout } = await runBuffer('ffmpeg', ['-hide_banner', '-nostdin', '-loglevel', 'error', '-protocol_whitelist', 'file',
    '-ss', (atMs / 1000).toFixed(2), '-i', input, '-frames:v', '1', '-vf', 'scale=9:8:flags=area,format=gray',
    '-f', 'rawvideo', 'pipe:1'], 60_000);
  if (stdout.length < 72) throw new Error('no frame for hash');
  let bits = 0n;
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    bits = (bits << 1n) | (stdout[y * 9 + x] > stdout[y * 9 + x + 1] ? 1n : 0n);
  }
  return bits.toString(16).padStart(16, '0');
}

export function hammingHex(a: string, b: string): number {
  let x = BigInt('0x' + a) ^ BigInt('0x' + b);
  let n = 0;
  while (x) { n += Number(x & 1n); x >>= 1n; }
  return n;
}

function runBuffer(cmd: string, args: string[], timeoutMs: number): Promise<{ stdout: Buffer }> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const chunks: Buffer[] = [];
    let err = '';
    child.stdout.on('data', (d: Buffer) => chunks.push(d));
    child.stderr.on('data', (d) => { err += d; });
    const t = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.on('error', (e) => { clearTimeout(t); reject(e); });
    child.on('close', (code) => { clearTimeout(t); code === 0 ? resolve({ stdout: Buffer.concat(chunks) }) : reject(new Error(err.slice(-300))); });
  });
}

export async function extractPoster(input: string, outFile: string, durationMs: number, maxShortSide = 720, atMs?: number) {
  const at = atMs !== undefined ? (Math.min(atMs, Math.max(0, durationMs - 100)) / 1000).toFixed(2) : Math.min(1, durationMs / 2000).toFixed(2);
  await run('ffmpeg', [
    '-hide_banner', '-nostdin', '-y', '-loglevel', 'error', '-protocol_whitelist', 'file',
    '-ss', at, '-i', input, '-frames:v', '1',
    '-vf', `scale='if(gt(iw,ih),-2,min(${maxShortSide},iw))':'if(gt(iw,ih),min(${maxShortSide},ih),-2)'`,
    '-q:v', '3', outFile,
  ], 120_000);
}

export async function listFiles(dir: string, base = dir): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await listFiles(full, base));
    else if ((await stat(full)).size > 0) out.push(path.relative(base, full));
  }
  return out.sort();
}

export function contentTypeFor(file: string): string {
  if (file.endsWith('.m3u8')) return 'application/vnd.apple.mpegurl';
  if (file.endsWith('.ts')) return 'video/mp2t';
  if (file.endsWith('.jpg')) return 'image/jpeg';
  return 'application/octet-stream';
}
