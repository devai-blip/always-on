// Real WebRTC in headless Chrome: 3-way mesh call, MITM rejection, intruder rejection, P2P live.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import sodium from 'libsodium-wrappers-sumo';
import { chromium } from 'playwright';

const here = path.dirname(new URL(import.meta.url).pathname);
const out = mkdtempSync(path.join(tmpdir(), 'p2p-'));

test('P2P mesh + live over real WebRTC', { timeout: 180_000 }, async () => {
  execFileSync(path.join(here, '../../../node_modules/.bin/esbuild'), [path.join(here, 'p2p-harness.ts'), '--bundle', '--format=iife',
    `--outfile=${out}/h.js`, '--platform=browser', '--log-level=error'], { cwd: here });
  writeFileSync(`${out}/index.html`, '<!doctype html><script src="h.js"></script>');
  const server = createServer((req, res) => {
    const f = req.url === '/h.js' ? 'h.js' : 'index.html';
    res.writeHead(200, { 'Content-Type': f.endsWith('.js') ? 'text/javascript' : 'text/html' });
    res.end(readFileSync(path.join(out, f)));
  }).listen(18766);

  const { createE2EE } = await import('../../../packages/e2ee/src/index.ts');
  await sodium.ready;
  const e = createE2EE(sodium);
  const mk = () => {
    const userId = randomUUID(); const master = e.generateMasterKey(); const device = e.generateDeviceKeys(userId, randomUUID());
    const record = { userId, deviceId: device.deviceId, boxPk: device.boxPk, signPk: device.signPk, identityVersion: 1, masterSignPk: master.publicKey,
      cert: e.certifyDevice(master, { userId, deviceId: device.deviceId, boxPk: device.boxPk, signPk: device.signPk, identityVersion: 1 }) };
    return { userId, device, record };
  };
  const [a, b, c, intruder] = [mk(), mk(), mk(), mk()];
  const records = Object.fromEntries([a, b, c].map((p) => [p.device.deviceId, p.record]));

  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome',
    args: ['--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  try {
    const ctx = await browser.newContext();
    const open = async (p, mode, extra = {}) => {
      const page = await ctx.newPage();
      await page.goto('http://127.0.0.1:18766/');
      await page.evaluate((cfg) => window.startPeer(cfg), { userId: p.userId, device: p.device, records, mode, ...extra });
      return page;
    };
    const waitFor = async (page, pred, ms = 30_000) => {
      const t0 = Date.now();
      for (;;) {
        const s = await page.evaluate(() => window.peerStatus());
        if (pred(s)) return s;
        if (Date.now() - t0 > ms) return s;
        await new Promise((r) => setTimeout(r, 300));
      }
    };

    // 1. three-way mesh call: everyone sees two remote videos
    const pa = await open(a, 'mesh'), pb = await open(b, 'mesh'), pc = await open(c, 'mesh');
    for (const p of [pa, pb, pc]) {
      const s = await waitFor(p, (x) => x.connected === 2 && x.bytes > 10000);
      assert.equal(s.connected, 2, `mesh peer sees ${JSON.stringify(s)}`);
      assert.ok(s.bytes > 10000, 'media bytes flow');
    }

    // 2. an unknown device joins: its offers/answers are rejected, nobody connects to it
    const px = await open(intruder, 'mesh');
    await new Promise((r) => setTimeout(r, 4000));
    const sx = await px.evaluate(() => window.peerStatus());
    assert.equal(sx.connected + sx.peers, 0, `intruder gets no connection ${JSON.stringify(sx)}`);
    assert.equal(sx.bytes, 0);
    const sa = await pa.evaluate(() => window.peerStatus());
    assert.equal(sa.connected, 2);
    assert.ok(sa.rejected + (await pb.evaluate(() => window.peerStatus())).rejected + (await pc.evaluate(() => window.peerStatus())).rejected >= 1);
    for (const p of [pa, pb, pc, px]) await p.close();

    // 3. a man-in-the-middle swaps DTLS fingerprints: signatures fail, no media flows
    const ctx2 = await browser.newContext();
    const open2 = async (p, mode, extra = {}) => {
      const page = await ctx2.newPage();
      await page.goto('http://127.0.0.1:18766/');
      await page.evaluate((cfg) => window.startPeer(cfg), { userId: p.userId, device: p.device, records, mode, ...extra });
      return page;
    };
    const m1 = await open2(a, 'mesh', { tamper: true }), m2 = await open2(b, 'mesh');
    await new Promise((r) => setTimeout(r, 4000));
    const t1 = await m1.evaluate(() => window.peerStatus()), t2 = await m2.evaluate(() => window.peerStatus());
    assert.equal(t1.connected + t2.connected, 0, 'tampered call must not connect');
    assert.equal(t1.bytes + t2.bytes, 0, 'no media through a tampered call');
    assert.ok(t1.rejected + t2.rejected >= 1);
    await m1.close(); await m2.close();

    // 4. P2P live: one host, two viewers watch, viewers send nothing
    const ctx3 = await browser.newContext();
    const open3 = async (p, mode) => {
      const page = await ctx3.newPage();
      await page.goto('http://127.0.0.1:18766/');
      await page.evaluate((cfg) => window.startPeer(cfg), { userId: p.userId, device: p.device, records, mode });
      return page;
    };
    const host = await open3(a, 'host');
    const v1 = await open3(b, 'viewer'), v2 = await open3(c, 'viewer');
    for (const v of [v1, v2]) { const s = await waitFor(v, (x) => x.connected === 1 && x.bytes > 10000); assert.equal(s.connected, 1, 'viewer connected to host'); assert.ok(s.bytes > 10000, 'viewer receives media'); }
    const hs = await waitFor(host, (x) => x.connected === 2);
    assert.equal(hs.connected, 2);
    assert.equal(hs.bytes, 0, 'host receives no media from viewers');
  } finally {
    await browser.close();
    server.close();
  }
});
