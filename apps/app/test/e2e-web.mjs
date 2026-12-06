// End-to-end check of the single-file web app against the live Supabase project.
// Two people sign up, finish onboarding, get device keys, post, and chat end-to-end encrypted.
// Usage: node test/e2e-web.mjs            -> serves dist/ under /always-on like GitHub Pages
//        node test/e2e-web.mjs <file.html> -> the single-file build
//        node test/e2e-web.mjs <https url> -> a live site
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

let url, server;
const arg = process.argv[2];
if (arg && /^https?:/.test(arg)) url = arg;
else if (arg) url = 'file://' + path.resolve(arg);
else {
  const dist = path.resolve('dist');
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.ttf': 'font/ttf' };
  server = http.createServer((req, res) => {
    const u = decodeURIComponent(req.url.split('?')[0]);
    if (!u.startsWith('/always-on')) { res.writeHead(404); return res.end(); }
    let f = path.join(dist, u.slice('/always-on'.length));
    if (!f.startsWith(dist) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(dist, '404.html');
    res.writeHead(200, { 'Content-Type': types[path.extname(f)] ?? 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  }).listen(0);
  url = `http://localhost:${server.address().port}/always-on/`;
}
const stamp = Date.now().toString(36);
const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
const shot = async (p, name) => p.screenshot({ path: `/tmp/e2e-${name}.png` });
const step = (m) => console.log('•', m);
const toChats = async (p) => {
  for (let i = 0; i < 4; i++) {
    const tab = p.getByRole('tab', { name: /Chat/ }).first();
    if (await tab.isVisible().catch(() => false)) { await tab.click(); return; }
    await back(p); await p.waitForTimeout(700);
  }
  throw new Error('chat tab not reachable');
};
const back = async (p) => p.getByRole('button', { name: /back|kembali/i }).first().click({ timeout: 4000 }).catch(() => p.goBack());

async function person(tag) {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 800 } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log(`[${tag} pageerror]`, e.message));
  p.on('response', async (r) => { if (r.status() >= 400) console.log(`[${tag} ${r.status()}]`, r.request().method(), r.url().replace(/^https:\/\/[^/]+/, '').slice(0, 160), (await r.text().catch(() => '')).slice(0, 300)); });
  p.on('console', (m) => { if (m.type() === 'error') console.log(`[${tag} console]`, m.text().slice(0, 300)); });
  await p.goto(url);
  await p.getByRole('tab', { name: 'Daftar' }).click();
  const email = `ao.e2e.${tag}.${stamp}@example.com`;
  await p.getByRole('textbox', { name: 'Email' }).fill(email);
  await p.getByLabel('Kata sandi').fill('rahasia-kuat-123');
  await p.getByRole('button', { name: 'Daftar', exact: true }).click();
  await p.getByLabel('Username').waitFor({ timeout: 30000 });
  const username = `e2e_${tag}_${stamp}`.slice(0, 30);
  await p.getByLabel('Username').fill(username);
  await p.getByLabel('Nama tampilan').fill(`Tes ${tag.toUpperCase()}`);
  await p.getByLabel('Tanggal lahir (TTTT-BB-HH)').fill('1999-05-17');
  await p.getByRole('button', { name: 'Simpan' }).click();
  await p.getByText('Untukmu').first().waitFor({ timeout: 60000 });
  step(`${tag}: signed up, onboarded, device keys made (${username})`);
  return { ctx, p, username };
}

let failed = false;
try {
  const a = await person('a');
  const b = await person('b');

  // A posts publicly; B sees it in "For you"
  await a.p.getByLabel('Buat', { exact: true }).first().click();
  await a.p.getByLabel('Apa yang terjadi?').fill(`Halo dari Always On #uji${stamp}`);
  await a.p.getByRole('button', { name: 'Posting' }).click();
  await a.p.getByText('Komentar · 0').waitFor({ timeout: 30000 });
  if (await a.p.locator('text=post/[id]').count()) throw new Error('raw route name shown as title');
  step('a: posted, post page open');
  await a.p.getByRole('button', { name: /back|kembali/i }).first().click({ timeout: 5000 }).catch(() => a.p.goBack());
  await a.p.getByText('Untukmu').first().waitFor({ timeout: 30000 });
  await b.p.reload();
  await b.p.getByText(`Halo dari Always On #uji${stamp}`).first().waitFor({ timeout: 30000 });
  step('b: sees a\'s post in the feed');

  // A starts an encrypted chat with B
  await a.p.getByRole('tab', { name: /Chat/ }).or(a.p.getByText('Chat', { exact: true })).first().click();
  await a.p.getByLabel('Chat baru').click();
  await a.p.getByLabel('Username').fill(b.username);
  await a.p.getByText(`@${b.username}`).filter({ visible: true }).first().click({ timeout: 30000 });
  const msg = `Pesan rahasia ${stamp}`;
  await a.p.getByLabel('Tulis pesan').fill(msg);
  await a.p.getByLabel('Kirim').click();
  await a.p.getByText(msg, { exact: true }).first().waitFor({ timeout: 30000 });
  step('a: sent an E2E message');

  // B finds it under message requests, reads it decrypted, accepts and replies
  await b.p.getByRole('tab', { name: /Chat/ }).or(b.p.getByText('Chat', { exact: true })).first().click();
  await b.p.getByText('Permintaan').first().click();
  await b.p.getByText(msg).first().click({ timeout: 30000 });
  await b.p.getByText(msg, { exact: true }).first().waitFor({ timeout: 45000 });
  step('b: decrypted a\'s message');
  await b.p.getByRole('button', { name: 'Terima' }).click();
  const reply = `Balasan aman ${stamp}`;
  await b.p.getByLabel('Tulis pesan').fill(reply);
  await b.p.getByLabel('Kirim').click();
  await a.p.getByText(reply, { exact: true }).first().waitFor({ timeout: 45000 });
  step('a: decrypted b\'s reply in real time');
  await shot(a.p, 'chat-a');
  await shot(b.p, 'chat-b');

  // A calls B: free peer-to-peer media, signed offers, DTLS-SRTP encryption
  await a.p.getByLabel('Panggilan suara').click();
  await b.p.getByRole('button', { name: 'Jawab' }).click({ timeout: 30000 });
  await b.p.getByRole('button', { name: 'Jawab' }).waitFor({ state: 'detached', timeout: 10000 });
  await a.p.getByText('Terenkripsi end-to-end (P2P)').first().waitFor({ timeout: 45000 });
  await b.p.getByText('Terenkripsi end-to-end (P2P)').first().waitFor({ timeout: 45000 });
  const live = async (p) => p.evaluate(() => [...document.querySelectorAll('video, audio')].some((v) => {
    const s = v.srcObject; return !!s && s.getTracks().some((t) => t.readyState === 'live'); }));
  if (!(await live(a.p)) || !(await live(b.p))) throw new Error('call connected but no live media');
  step('voice call connected peer-to-peer on both sides');
  await shot(a.p, 'call-a');
  await a.p.getByRole('button', { name: 'Keluar' }).click();
  await b.p.getByRole('button', { name: 'Keluar' }).click().catch(() => {});

  // A makes a group with B: sender-key encryption
  await a.p.waitForTimeout(1500);
  await toChats(a.p);
  await a.p.getByLabel('Chat baru').click();
  await a.p.waitForTimeout(1000);
  await a.p.getByText('Grup', { exact: true }).filter({ visible: true }).last().click();
  await a.p.getByLabel('Nama grup').fill(`Grup uji ${stamp}`);
  await a.p.getByLabel('Username').fill(b.username);
  await a.p.getByText(`@${b.username}`).filter({ visible: true }).first().click({ timeout: 30000 });
  await a.p.getByRole('button', { name: 'Buat', exact: true }).click();
  const gmsg = `Halo grup ${stamp}`;
  await a.p.getByLabel('Tulis pesan').fill(gmsg);
  await a.p.getByLabel('Kirim').click();
  await a.p.getByText(gmsg, { exact: true }).first().waitFor({ timeout: 30000 });
  await toChats(b.p);
  await b.p.getByText('Semua', { exact: true }).filter({ visible: true }).first().click();
  await b.p.getByText(`Grup uji ${stamp}`).first().click({ timeout: 30000 });
  await b.p.getByText(gmsg, { exact: true }).first().waitFor({ timeout: 45000 });
  step('b: decrypted a group message (sender keys)');
  await shot(b.p, 'group-b');
  await toChats(a.p); await a.p.waitForTimeout(1500); await shot(a.p, 'chats-a');
  a.p.on('response', async (r) => { if (r.url().includes('/rest/v1/posts?select=id')) console.log('[profile posts]', r.status(), (await r.text().catch(() => '')).slice(0, 200)); });
  await a.p.getByRole('tab', { name: /Profil/ }).first().click();
  await a.p.getByText(`Halo dari Always On`).first().waitFor({ timeout: 15000 });
  step('a: own post listed on profile');
  await shot(a.p, 'profile-a');
  await a.p.setViewportSize({ width: 390, height: 844 }); await a.p.waitForTimeout(1500); await shot(a.p, 'profile-a-phone');
} catch (e) {
  failed = true;
  console.error('FAILED:', e.message.split('\n').slice(0, 14).join(' | '));
  for (const [i, c] of browser.contexts().entries()) for (const p of c.pages()) await shot(p, `fail-${i}`);
} finally {
  await browser.close(); server?.close();
}
console.log(failed ? 'E2E FAILED' : 'E2E PASSED');
process.exit(failed ? 1 : 0);
