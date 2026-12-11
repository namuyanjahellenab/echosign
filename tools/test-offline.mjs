// End-to-end offline test: install the app, go offline, reload, and check that the home
// screen appears with its styles, logo and fonts.
//
//   node tools/test-offline.mjs            (needs Node 22+ and Microsoft Edge or Google Chrome)
//   BROWSER=/path/to/chrome node tools/test-offline.mjs
//
// The app is served under /echosign/ like GitHub Pages, including Pages' Jekyll rule: files
// starting with _ are left out unless the folder has a .nojekyll file. Exit code 0 = passed.
// Developer tool only; it changes nothing in the project.
import http from 'node:http';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, statSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const BASE = '/echosign/';
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.wasm': 'application/wasm',
  '.mp4': 'video/mp4', '.webm': 'video/webm',
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log('[offline test]', ...a);

/* ---------- a static server that behaves like GitHub Pages ---------- */
const nojekyll = existsSync(join(ROOT, '.nojekyll'));
const sockets = new Set();
const server = http.createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (path === BASE.slice(0, -1)) { res.writeHead(301, { Location: BASE }); res.end(); return; }
  if (!path.startsWith(BASE)) { res.writeHead(404); res.end(); return; }
  let rel = path.slice(BASE.length) || 'index.html';
  if (rel.endsWith('/')) rel += 'index.html';
  const file = resolve(ROOT, rel);
  const jekyllDrops = !nojekyll && rel.split('/').some((s) => s.startsWith('_'));
  if (!file.startsWith(ROOT + sep) || jekyllDrops || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': TYPES[extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'max-age=600' });
  res.end(readFileSync(file));
});
server.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const ORIGIN = `http://127.0.0.1:${server.address().port}`;
const stopServer = () => { server.close(); for (const s of sockets) s.destroy(); };

/* ---------- the browser ---------- */
const candidates = [
  process.env.BROWSER,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge',
].filter(Boolean);
const exe = candidates.find((p) => existsSync(p));
if (!exe) { console.error('No Edge or Chrome found. Set BROWSER=/path/to/browser.'); process.exit(2); }
const profile = mkdtempSync(join(tmpdir(), 'echosign-offline-'));
const port = 9500 + Math.floor(Math.random() * 400);
const browser = spawn(exe, ['--headless=new', '--disable-gpu', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });

let targets = [];
for (let i = 0; i < 100 && !targets.find((t) => t.type === 'page'); i++) {
  try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); } catch { /* starting */ }
  await sleep(200);
}
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0;
const pending = new Map();
const failed = [];
let watchFailures = false;
const requests = new Map();
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Network.requestWillBeSent') requests.set(m.params.requestId, m.params.request.url);
  if (watchFailures && m.method === 'Network.loadingFailed') failed.push(`${requests.get(m.params.requestId)} (${m.params.errorText})`);
  if (watchFailures && m.method === 'Network.responseReceived' && m.params.response.status >= 400) failed.push(`${m.params.response.url} (${m.params.response.status})`);
});
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;
const until = async (expression, ms) => {
  const t = Date.now();
  while (Date.now() - t < ms) { if (await evaluate(expression).catch(() => false)) return true; await sleep(1000); }
  return false;
};

let ok = false;
try {
  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');

  // 1. Install online.
  log(`installing from ${ORIGIN}${BASE} (.nojekyll ${nojekyll ? 'present' : 'MISSING'})`);
  await send('Page.navigate', { url: ORIGIN + BASE });
  const ready = await until(`/Offline ready/.test(document.querySelector('#net-status')?.textContent || '')`, 15 * 60 * 1000);
  if (!ready) throw new Error('"Offline ready" never showed: the service worker did not cache every file.');
  log('installed and "Offline ready"');
  await evaluate(`localStorage.setItem('echosign.welcomeSeen', '1')`); // go straight to Home

  // 2. Offline: the server is gone and the browser has no network.
  stopServer();
  await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  watchFailures = true;
  log('offline; opening the app again');
  // A plain load, like opening the installed app. (A hard reload would skip the worker.)
  await send('Page.navigate', { url: 'about:blank' });
  await sleep(500);
  await send('Page.navigate', { url: ORIGIN + BASE });

  // 3. The home screen, styled, with the logo and fonts.
  const home = await until(`(() => {
    const app = document.querySelector('#app');
    return app && !app.hidden && !document.querySelector('#splash')
      && /^#?home$|^$/.test(location.hash.replace('#', '')) && !document.querySelector('[data-route="home"]').hidden;
  })()`, 120000);
  const report = await evaluate(`(async () => {
    await document.fonts.ready;
    const css = getComputedStyle(document.body);
    const logo = document.querySelector('.brand-mark img');
    return {
      online: navigator.onLine,
      styled: getComputedStyle(document.documentElement).getPropertyValue('--primary').trim() !== '' && css.fontFamily.includes('Lexend'),
      font: document.fonts.check('16px "Lexend Deca"'),
      logo: !!logo && logo.complete && logo.naturalWidth > 0,
      images: [...document.images].filter((i) => i.complete && i.naturalWidth === 0 && i.getAttribute('src')).map((i) => i.getAttribute('src')),
      title: document.querySelector('[data-route="home"] h1')?.textContent.trim(),
    };
  })()`);
  log('result:', JSON.stringify(report));
  if (failed.length) log('requests that failed offline:\n  ' + failed.join('\n  '));
  ok = home && report && !report.online && report.styled && report.font && report.logo && !report.images.length && !failed.length;
  if (!home) log('FAIL: the home screen did not appear offline');
} catch (e) {
  log('FAIL:', e.message);
} finally {
  ws.close();
  browser.kill();
  stopServer();
  await sleep(500);
  try { rmSync(profile, { recursive: true, force: true }); } catch { /* still locked: the OS cleans temp */ }
}
log(ok ? 'PASSED: the home screen works offline' : 'FAILED');
process.exit(ok ? 0 : 1);
