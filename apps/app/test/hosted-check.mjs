// Serves dist/ like a free static host (SPA fallback) and checks the PWA pieces load.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
const dist = path.resolve('dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.ttf': 'font/ttf', '.ico': 'image/x-icon' };
const server = http.createServer((req, res) => {
  let f = path.join(dist, decodeURIComponent(req.url.split('?')[0]));
  if (!f.startsWith(dist) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(dist, 'index.html');
  res.writeHead(200, { 'Content-Type': types[path.extname(f)] ?? 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
}).listen(0);
const port = server.address().port;
const b = await chromium.launch();
const p = await b.newPage();
await p.goto(`http://localhost:${port}/settings/appearance`);
await p.waitForTimeout(5000);
const r = await p.evaluate(async () => ({
  manifest: !!document.querySelector('link[rel=manifest]'),
  sw: !!(await navigator.serviceWorker.getRegistration()),
  text: document.body.innerText.slice(0, 80),
}));
console.log(JSON.stringify(r));
await b.close(); server.close();
