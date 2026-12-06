// After `expo export --platform web`:
//  1. dist/index.html gets the PWA tags (manifest, icons, theme colour) -> host the dist folder for the full PWA.
//  2. dist-single/always-on.html: the whole app in ONE file (scripts, chunks, fonts, images inlined).
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const dist = path.join(root, 'dist');
// GitHub Pages serves the app under /always-on (app.json experiments.baseUrl)
const base = (JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8')).expo.experiments?.baseUrl ?? '').replace(/\/$/, '');
const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const html0 = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');

const pwaTags = [
  '<meta name="description" content="Always On — feed, video pendek & panjang, story, chat terenkripsi, panggilan dan siaran langsung dalam satu app." />',
  '<meta name="theme-color" content="#0E0F12" />',
  '<meta name="apple-mobile-web-app-capable" content="yes" />',
  '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />',
  `<link rel="manifest" href="${base}/manifest.webmanifest" />`,
  `<link rel="apple-touch-icon" href="${base}/apple-touch-icon.png" />`,
  '<link rel="preconnect" href="https://fonts.googleapis.com" />',
  '<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet" />',
].join('\n    ');
const hosted = html0.replace('<html lang="en">', '<html lang="id">').replace('<title>Always On</title>', `<title>Always On</title>\n    ${pwaTags}`);
fs.writeFileSync(path.join(dist, 'index.html'), hosted);
// GitHub Pages: unknown paths get 404.html (same app = SPA fallback); .nojekyll keeps the _expo folder
fs.writeFileSync(path.join(dist, '404.html'), hosted);
fs.writeFileSync(path.join(dist, '.nojekyll'), '');

// ---- single file ----
const mime = (f) => ({ '.png': 'image/png', '.jpg': 'image/jpeg', '.ttf': 'font/ttf', '.js': 'text/javascript', '.ico': 'image/x-icon' }[path.extname(f)] ?? 'application/octet-stream');
const dataUrl = (file) => `data:${mime(file)};base64,${fs.readFileSync(file).toString('base64')}`;

const entryRel = html0.match(new RegExp(`<script src="${esc(base)}(/_expo/static/js/web/entry-[^"]+\\.js)"`))[1];
let js = fs.readFileSync(path.join(dist, entryRel), 'utf8');
// lazily loaded chunks and assets: inline as data: URLs where the bundle names them
js = js.replace(new RegExp(`"${esc(base)}(/_expo/static/js/web/[^"]+\\.js)"`, 'g'), (m, rel) => JSON.stringify(dataUrl(path.join(dist, rel))));
js = js.replace(new RegExp(`"${esc(base)}(/assets/[^"]+\\.(?:png|jpg|ttf))"`, 'g'), (m, rel) => JSON.stringify(dataUrl(path.join(dist, rel))));
// inline scripts have no src: let import.meta.url fall back to the page address
js = js.split('document.currentScript?.src').join('(document.currentScript?.src||location.href)');
const left = js.match(new RegExp(`"${esc(base)}/(?:assets|_expo)/[^"]+"`, 'g'));
if (left) throw new Error('not inlined: ' + left.slice(0, 5).join(', '));

// Opened from a file or another folder: run the app at its base path (file:// cannot change its path, so navigate in memory)
const shim = `(function(){var B=${JSON.stringify(base)};var p=location.pathname;
if(p===B||p.indexOf(B+'/')===0)return;
var H=history,rs=H.replaceState.bind(H),ps=H.pushState.bind(H);
try{rs(H.state,'',B+'/'+location.search+location.hash);return}catch(e){}
H.replaceState=function(s,t,u){try{return rs(s,t,u)}catch(e){return rs(s,t)}};
H.pushState=function(s,t,u){try{return ps(s,t,u)}catch(e){return ps(s,t)}};})();`;

const icon = dataUrl(path.join(root, 'public', 'icon-192.png'));
const safeJs = js.replace(/<\/script/gi, '<\\/script');
const single = hosted
  .replace(/<link rel="icon" href="[^"]*"\/>/, '<link rel="icon" href=""/>')
  .replace(/\s*<link rel="manifest"[^>]*>/, '')
  .replace(/<link rel="apple-touch-icon"[^>]*>/, `<link rel="apple-touch-icon" href="${icon}" />`)
  .replace(/<link rel="icon"[^>]*>/, `<link rel="icon" href="${icon}"/>`)
  .replace(/<script src="[^"]+" defer><\/script>/, () => `<script>${shim}</script>\n<script>${safeJs}</script>`);
fs.mkdirSync(path.join(root, 'dist-single'), { recursive: true });
fs.writeFileSync(path.join(root, 'dist-single', 'always-on.html'), single);
console.log('hosted index patched; single file', (single.length / 1024 / 1024).toFixed(2), 'MB');
