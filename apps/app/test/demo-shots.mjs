// Screenshots for the launch page, made with the real app and two sample accounts (removed afterwards).
import { chromium } from 'playwright';
import path from 'node:path';
const url = 'file://' + path.resolve('dist-single/always-on.html');
const out = process.argv[2] ?? '/tmp/shots';
const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
async function person(user, name, phone) {
  const ctx = await b.newContext(phone ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 } : { viewport: { width: 1280, height: 820 }, deviceScaleFactor: 1.5 });
  const p = await ctx.newPage();
  await p.goto(url);
  await p.getByText('Belum punya akun? Daftar').click();
  await p.getByLabel('Email').fill(`ao.e2e.${user}.${Date.now()}@example.com`);
  await p.getByLabel('Kata sandi').fill('rahasia-kuat-123');
  await p.getByRole('button', { name: 'Daftar', exact: true }).click();
  await p.getByLabel('Username').fill(user);
  await p.getByLabel('Nama tampilan').fill(name);
  await p.getByLabel('Tanggal lahir (TTTT-BB-HH)').fill('1998-03-12');
  await p.getByRole('button', { name: 'Simpan' }).click();
  await p.getByText('Untukmu').first().waitFor({ timeout: 60000 });
  return p;
}
const post = async (p, text) => {
  await p.getByLabel('Buat', { exact: true }).first().click();
  await p.getByLabel('Apa yang terjadi?').fill(text);
  await p.getByRole('button', { name: 'Posting' }).click();
  await p.getByText('Komentar · 0').waitFor({ timeout: 30000 });
  await p.getByRole('button', { name: /back|kembali/i }).first().click({ timeout: 4000 }).catch(() => p.goBack());
  await p.getByText('Untukmu').first().waitFor();
};
const send = async (p, text) => {
  await p.getByLabel('Tulis pesan').fill(text);
  await p.getByLabel('Kirim').click();
  await p.getByText(text, { exact: true }).first().waitFor({ timeout: 30000 });
};
const rani = await person('rani.kusuma', 'Rani Kusuma', true);
const dimas = await person('dimas.pratama', 'Dimas Pratama', false);
await post(dimas, 'Senja di Pantai Anyer sore ini. Siapa ikut minggu depan? #liburan #anyer');
await post(rani, 'Akhirnya selesai juga tugas akhir. Terima kasih semua yang sudah bantu! #wisuda2026');
// Rani follows Dimas so his messages are not a request
await rani.getByLabel('Cari').first().click();
await rani.getByLabel('Cari orang, post, #tagar').fill('dimas');
await rani.getByText('@dimas.pratama').filter({ visible: true }).first().click({ timeout: 30000 });
await rani.getByRole('button', { name: 'Ikuti' }).first().click();
await rani.waitForTimeout(1000);
await rani.getByRole('button', { name: 'Pesan' }).first().click();
await send(rani, 'Dim, jadi ke Anyer Sabtu?');
await rani.waitForTimeout(1500);
await dimas.getByRole('tab', { name: /Chat/ }).first().click();
await dimas.getByText('Permintaan', { exact: true }).filter({ visible: true }).first().click();
await dimas.getByText('Dim, jadi ke Anyer Sabtu?').filter({ visible: true }).first().click({ timeout: 30000 });
await dimas.getByRole('button', { name: 'Terima' }).click().catch(() => {});
await send(dimas, 'Jadi! Berangkat jam 6 pagi ya');
await send(rani, 'Siap. Aku bawa kamera 📷');
await send(dimas, 'Mantap, nanti kita bikin video pendek buat Always On');
await rani.waitForTimeout(2500);
await rani.screenshot({ path: `${out}/phone-chat.png` });
await dimas.getByRole('button', { name: /back|kembali/i }).first().click({ timeout: 4000 }).catch(() => dimas.goBack());
await dimas.getByRole('tab', { name: /Beranda/ }).first().click();
await dimas.getByText('Untukmu').filter({ visible: true }).first().click();
await dimas.getByText('Akhirnya selesai juga tugas akhir', { exact: false }).filter({ visible: true }).first().waitFor({ timeout: 30000 });
await dimas.getByText('Senja di Pantai Anyer', { exact: false }).filter({ visible: true }).first().waitFor({ timeout: 30000 });
await dimas.waitForTimeout(1500);
await dimas.screenshot({ path: `${out}/desktop-feed.png` });
await b.close();
console.log('shots done');
