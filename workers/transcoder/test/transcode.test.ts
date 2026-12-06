import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, writeFile, rm, access } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { LocalBackend, LocalStore, signV4, partName, type Job } from '../src/backend.js';
import { serveStatic } from '../src/worker.js';
import { readFileSync } from 'node:fs';
import { processJob } from '../src/process.js';
import { buildHlsArgs, computeLadder, frameDHash, parseEdit, probe } from '../src/media.js';

let root: string;
const owner = '00000000-0000-0000-0000-00000000000a';

function makeClip(file: string, w: number, h: number, seconds: number, audio: boolean, extra: string[] = []) {
  execFileSync('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', `testsrc2=size=${w}x${h}:rate=30:duration=${seconds}`,
    ...(audio ? ['-f', 'lavfi', '-i', `sine=frequency=440:duration=${seconds}`] : []),
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
    ...(audio ? ['-c:a', 'aac', '-shortest'] : []), ...extra, '-f', 'mp4', file,
  ]);
}

function job(mediaId: string, extra: Partial<Job> = {}): Job {
  return { job_id: `job-${mediaId}`, media_id: mediaId, owner_id: owner, source_path: `${owner}/${mediaId}/source`, attempts: 1, mime: 'video/mp4', ...extra };
}
const store = () => new LocalStore(path.join(root, 'out'));
const backend = (blocked: string[] = []) => new LocalBackend(path.join(root, 'src'), [], blocked);

before(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'ao-test-'));
  await mkdir(path.join(root, 'src', owner, 'landscape'), { recursive: true });
  await mkdir(path.join(root, 'src', owner, 'portrait'), { recursive: true });
  await mkdir(path.join(root, 'src', owner, 'rotated'), { recursive: true });
  await mkdir(path.join(root, 'src', owner, 'bogus'), { recursive: true });
  makeClip(path.join(root, 'src', owner, 'landscape', 'source'), 1280, 720, 9, true);
  // phone-style vertical short without audio
  makeClip(path.join(root, 'src', owner, 'portrait', 'source'), 720, 1280, 5, false);
  // landscape pixels with a 90° rotation flag = displayed as portrait (typical phone recording)
  const flat = path.join(root, 'flat.mp4');
  makeClip(flat, 854, 480, 3, true);
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-display_rotation', '90', '-i', flat,
    '-c', 'copy', '-f', 'mp4', path.join(root, 'src', owner, 'rotated', 'source')]);
  await writeFile(path.join(root, 'src', owner, 'bogus', 'source'), '#EXTM3U\n#EXT-X-TARGETDURATION:1\nhttp://169.254.169.254/latest\n');
});

after(async () => { await rm(root, { recursive: true, force: true }); });

test('ladder never upscales and keeps aspect ratio', () => {
  assert.deepEqual(computeLadder({ width: 1280, height: 720, fps: 30 }).map((r) => `${r.width}x${r.height}`),
    ['426x240', '640x360', '854x480', '1280x720']);
  assert.deepEqual(computeLadder({ width: 1080, height: 1920, fps: 60 }).map((r) => `${r.name}:${r.width}x${r.height}@${r.fps}`),
    ['240p:240x426@30', '360p:360x640@30', '480p:480x854@30', '720p:720x1280@60', '1080p:1080x1920@60']);
  assert.deepEqual(computeLadder({ width: 160, height: 120, fps: 15 }).map((r) => `${r.name}:${r.width}x${r.height}`),
    ['120p:160x120']);
});

test('ffmpeg args align keyframes across renditions and refuse network protocols', () => {
  const args = buildHlsArgs('in', 'out', computeLadder({ width: 1280, height: 720, fps: 30 }), true);
  assert.ok(args.includes('-protocol_whitelist') && args[args.indexOf('-protocol_whitelist') + 1] === 'file');
  assert.ok(args.includes('expr:gte(t,n_forced*4)'));
  assert.equal(args[args.indexOf('-var_stream_map') + 1], 'v:0,a:0,name:240p v:1,a:1,name:360p v:2,a:2,name:480p v:3,a:3,name:720p');
});

test('landscape 720p with audio -> 4-rung HLS ladder + poster', { timeout: 180_000 }, async () => {
  const res = await processJob(job('landscape'), backend(), store(), { workDir: root });
  const base = path.join(root, 'out', owner, 'landscape');
  const master = await readFile(path.join(base, 'master.m3u8'), 'utf8');
  for (const r of ['240p', '360p', '480p', '720p']) assert.ok(master.includes(`${r}/index.m3u8`), `master lists ${r}`);
  assert.match(master, /RESOLUTION=1280x720/);
  assert.match(master, /CODECS="avc1\.[0-9a-f]+,mp4a\.40\.2"/);
  // every variant is a complete VOD playlist with ~4 s segments
  for (const r of ['240p', '720p']) {
    const pl = await readFile(path.join(base, r, 'index.m3u8'), 'utf8');
    assert.match(pl, /#EXT-X-PLAYLIST-TYPE:VOD/);
    assert.match(pl, /#EXT-X-ENDLIST/);
    const segs = pl.split('\n').filter((l) => l.endsWith('.ts'));
    assert.ok(segs.length >= 2 && segs.length <= 4, `${r} has ${segs.length} segments`);
  }
  const top = await probe(path.join(base, '720p', 'seg_00000.ts'));
  assert.equal(`${top.width}x${top.height}`, '1280x720');
  assert.ok(top.hasAudio);
  await access(path.join(base, 'poster.jpg'));
  assert.equal(res.width, 1280);
  assert.ok(Math.abs(res.durationMs - 9000) < 200);
  assert.equal(res.renditions.length, 4);
});

test('vertical short without audio -> portrait rungs, video-only HLS', { timeout: 180_000 }, async () => {
  const res = await processJob(job('portrait'), backend(), store(), { workDir: root });
  const master = await readFile(path.join(root, 'out', owner, 'portrait', 'master.m3u8'), 'utf8');
  assert.match(master, /RESOLUTION=720x1280/);
  assert.doesNotMatch(master, /mp4a/);
  assert.equal(res.height, 1280);
});

test('rotation flag is honoured (phone recordings)', { timeout: 120_000 }, async () => {
  const res = await processJob(job('rotated'), backend(), store(), { workDir: root });
  assert.ok(res.height > res.width, `expected portrait, got ${res.width}x${res.height}`);
  const seg = await probe(path.join(root, 'out', owner, 'rotated', '480p', 'seg_00000.ts'));
  assert.equal(`${seg.width}x${seg.height}`, '480x854');
});

test('a playlist disguised as a video is refused permanently, without fetching anything', async () => {
  await assert.rejects(processJob(job('bogus'), backend(), store(), { workDir: root }),
    (err: Error & { permanent?: boolean }) => err.permanent === true);
});

test('over-long videos are refused permanently', { timeout: 60_000 }, async () => {
  await assert.rejects(processJob(job('landscape'), backend(), store(), { workDir: root, maxDurationSeconds: 5 }),
    (err: Error & { permanent?: boolean }) => err.permanent === true && /longer than/.test(err.message));
});

test('multi-part upload is joined byte-exact (free plan: 50 MB per file)', { timeout: 180_000 }, async () => {
  const whole = readFileSync(path.join(root, 'src', owner, 'landscape', 'source'));
  await mkdir(path.join(root, 'src', owner, 'parts'), { recursive: true });
  const size = Math.ceil(whole.length / 3);
  for (let i = 0; i < 3; i++) {
    await writeFile(path.join(root, 'src', partName(`${owner}/parts/source`, 3, i + 1)), whole.subarray(i * size, (i + 1) * size));
  }
  const res = await processJob(job('parts', { parts: 3 }), backend(), store(), { workDir: root, maxRung: 480 });
  assert.equal(res.renditions.length, 3, 'maxRung 480 drops 720p');
  assert.ok(Math.abs(res.durationMs - 9000) < 200);
});

test('edits: trim, text overlay, mute', { timeout: 180_000 }, async () => {
  assert.deepEqual(parseEdit({ trimStartMs: -5, trimEndMs: 99999, texts: [{ text: '' }, { text: 'Halo 👋', color: 'red' }] }, 9000),
    { trimStartMs: 0, trimEndMs: 9000, texts: [{ text: 'Halo 👋', x: 0.5, y: 0.85, size: 0.06, color: '#FFFFFF', box: true }], muted: false, posterMs: undefined });
  const res = await processJob(job('landscape', { edit: { trimStartMs: 2000, trimEndMs: 6000, muted: true,
    texts: [{ text: "Always On: it's live", x: 0.5, y: 0.1, size: 0.08, color: '#FFB020' }] } }), backend(), store(), { workDir: root, maxRung: 360 });
  assert.ok(Math.abs(res.durationMs - 4000) < 50, `duration ${res.durationMs}`);
  const master = await readFile(path.join(root, 'out', owner, 'landscape', 'master.m3u8'), 'utf8');
  assert.doesNotMatch(master, /mp4a/, 'muted output has no audio');
  const segs = (await readFile(path.join(root, 'out', owner, 'landscape', '360p', 'index.m3u8'), 'utf8')).split('\n').filter((l) => l.endsWith('.ts'));
  assert.ok(segs.length >= 1 && segs.length <= 2);
});

test('uploads matching the abuse hash list are refused and flagged', { timeout: 60_000 }, async () => {
  const src = path.join(root, 'src', owner, 'landscape', 'source');
  const h = await frameDHash(src, 900);
  assert.match(h, /^[0-9a-f]{16}$/);
  const b = backend([h]);
  await assert.rejects(processJob(job('landscape'), b, store(), { workDir: root }), (err: Error & { permanent?: boolean }) => err.permanent === true);
  assert.equal(b.flagged.length, 1);
});

test('S3 SigV4 matches the AWS documentation example', () => {
  // "GET Object" example from the Amazon S3 Signature Version 4 documentation
  const h = signV4({
    method: 'GET', url: new URL('https://examplebucket.s3.amazonaws.com/test.txt'), region: 'us-east-1', service: 's3',
    accessKey: 'AKIAIOSFODNN7EXAMPLE', secretKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
    headers: { range: 'bytes=0-9' }, now: new Date('2013-05-24T00:00:00Z'),
    payloadHash: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
  });
  assert.match(h.authorization, /Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41$/);
  assert.match(h.authorization, /SignedHeaders=host;range;x-amz-content-sha256;x-amz-date/);
});

test('local output is served with CORS and byte ranges, without path traversal', async (t) => {
  const dir = path.join(root, 'served');
  await mkdir(path.join(dir, 'a'), { recursive: true });
  await writeFile(path.join(dir, 'a', 'seg_00000.ts'), '0123456789');
  const server = serveStatic(dir, 0);
  await new Promise((r) => server.once('listening', r));
  const port = (server.address() as { port: number }).port;
  t.after(() => server.close());
  const r1 = await fetch(`http://127.0.0.1:${port}/a/seg_00000.ts`, { headers: { Range: 'bytes=2-5' } });
  assert.equal(r1.status, 206);
  assert.equal(await r1.text(), '2345');
  assert.equal(r1.headers.get('access-control-allow-origin'), '*');
  const r2 = await fetch(`http://127.0.0.1:${port}/../../etc/passwd`);
  assert.ok(r2.status === 403 || r2.status === 404);
});
