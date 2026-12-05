#!/usr/bin/env node
// Sweep every page of the built site for layout breakage, at phone and desktop widths, light and dark.
//   audit.mjs <base-url> <out-dir> [--only <substring>] [--widths 390,1280] [--schemes light,dark]
// Pages come from <base>/sitemap.xml plus /404.html. For each page × width × scheme it checks:
//   overflow   an element pokes past the right edge of the screen (sideways scroll on a phone)
//   overlap    two different pieces of text are drawn on top of each other
//   icon       an absolutely placed ::before/::after icon sits on its own element's text
//   contrast   text whose colour is too close to the background behind it (< 3:1)
//   image      an <img> whose file does not load
//   console    a JS error or failed request on the page
// Writes <out-dir>/findings.json (grouped by kind + element, with every page it shows up on)
// and one cropped screenshot per group, <out-dir>/<n>-<kind>.png. Exit 0 always; read findings.json.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const [base, outDir, ...rest] = process.argv.slice(2);
if (!base || !outDir) { console.error(readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(1, 11).join('\n')); process.exit(1); }
let only = null, widths = [390, 1280], schemes = ['light', 'dark'];
for (let i = 0; i < rest.length; i++) {
  if (rest[i] === '--only') only = rest[++i];
  else if (rest[i] === '--widths') widths = rest[++i].split(',').map(Number);
  else if (rest[i] === '--schemes') schemes = rest[++i].split(',');
  else { console.error(`unknown flag ${rest[i]}`); process.exit(1); }
}
mkdirSync(outDir, { recursive: true });

const origin = new URL(base).origin;
const sitemap = await (await fetch(`${origin}/sitemap.xml`)).text();
let pages = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => origin + new URL(m[1]).pathname);
pages.push(`${origin}/404.html`);
pages = [...new Set(pages)].filter((u) => !only || decodeURIComponent(u).includes(only));
console.error(`${pages.length} pages × ${widths.length} widths × ${schemes.length} schemes`);

// Runs inside the page. Returns raw findings with a stable "key" (kind + element path) for grouping.
const PROBE = String.raw`(async () => {
  const W = document.documentElement.clientWidth, out = [];
  const shown = (el) => { for (let e = el; e && e !== document; e = e.parentElement) { const s = getComputedStyle(e); if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity < 0.05) return false; } return true; };
  const fixed = (el) => { for (let e = el; e; e = e.parentElement) if (getComputedStyle(e).position === 'fixed') return true; return false; };
  const name = (el) => { const parts = []; for (let e = el; e && e.tagName !== 'BODY' && parts.length < 4; e = e.parentElement) { let p = e.tagName.toLowerCase(); if (e.id) { parts.unshift(p + '#' + e.id); break; } const c = [...e.classList].filter((x) => !/^(is-|d-|px-|py-|mt-|mb-|ms-|me-|col|row|lang)/.test(x)).slice(0, 2); if (c.length) p += '.' + c.join('.'); parts.unshift(p); } return parts.join(' > '); };
  const box = (r) => ({ x: Math.round(r.left + scrollX), y: Math.round(r.top + scrollY), w: Math.round(r.width), h: Math.round(r.height) });
  const clipsX = (el) => { for (let e = el.parentElement; e && e !== document.documentElement; e = e.parentElement) { const o = getComputedStyle(e).overflowX; if (o !== 'visible') return true; } return false; };

  // overflow: deepest elements that stick out past the right edge, outside any scrolling/clipping box
  const wide = [...document.body.querySelectorAll('*')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > W + 1 && !clipsX(e) && shown(e) && !fixed(e); });
  for (const e of wide.filter((e) => !wide.some((d) => d !== e && e.contains(d))).slice(0, 5))
    out.push({ kind: 'overflow', key: name(e), note: 'right edge ' + Math.round(e.getBoundingClientRect().right) + 'px > screen ' + W + 'px', box: box(e.getBoundingClientRect()) });

  // text line boxes
  const clipCache = new Map();
  const clipOf = (el) => {
    if (clipCache.has(el)) return clipCache.get(el);
    let c = { left: -1e9, right: 1e9, top: -1e9, bottom: 1e9 };
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
      const s = getComputedStyle(e);
      if (s.overflowX !== 'visible' || s.overflowY !== 'visible' || s.webkitLineClamp !== 'none') { const r = e.getBoundingClientRect(); c = { left: Math.max(c.left, r.left), right: Math.min(c.right, r.right), top: Math.max(c.top, r.top), bottom: Math.min(c.bottom, r.bottom) }; }
    }
    clipCache.set(el, c); return c;
  };
  const lines = [];
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, { acceptNode: (n) => n.textContent.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT });
  for (let n; (n = walk.nextNode());) {
    const el = n.parentElement;
    if (!el || ['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA'].includes(el.tagName) || !shown(el) || fixed(el)) continue;
    const rg = document.createRange(); rg.selectNodeContents(n);
    const clip = clipOf(el);
    for (const raw of rg.getClientRects()) {
      // text cut off by an overflow box (ellipsis, line clamp) is not drawn, so only the visible part counts
      const r = { left: Math.max(raw.left, clip.left), right: Math.min(raw.right, clip.right), top: Math.max(raw.top, clip.top), bottom: Math.min(raw.bottom, clip.bottom) };
      r.width = r.right - r.left; r.height = r.bottom - r.top;
      if (r.width > 2 && r.height > 2) lines.push({ el, r });
    }
  }
  const area = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  lines.sort((a, b) => a.r.top - b.r.top);
  const seen = new Set();
  for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length && lines[j].r.top < lines[i].r.bottom; j++) {
    const a = lines[i], b = lines[j];
    if (a.el === b.el || a.el.contains(b.el) || b.el.contains(a.el)) continue;
    const s = area(a.r, b.r);
    if (s < 0.3 * Math.min(a.r.width * a.r.height, b.r.width * b.r.height)) continue;
    const key = name(a.el) + '  ×  ' + name(b.el);
    if (seen.has(key)) continue; seen.add(key);
    const u = { left: Math.min(a.r.left, b.r.left), top: Math.min(a.r.top, b.r.top), right: Math.max(a.r.right, b.r.right), bottom: Math.max(a.r.bottom, b.r.bottom) };
    out.push({ kind: 'overlap', key, note: JSON.stringify(a.el.textContent.trim().slice(0, 30)) + ' / ' + JSON.stringify(b.el.textContent.trim().slice(0, 30)), box: box({ ...u, width: u.right - u.left, height: u.bottom - u.top }) });
  }

  // icon: absolutely placed pseudo-element boxes against the element's own first text lines
  for (const el of document.body.querySelectorAll('*')) {
    if (!shown(el) || fixed(el)) continue;
    for (const pseudo of ['::before', '::after']) {
      const s = getComputedStyle(el, pseudo);
      if (s.content === 'none' || s.content === 'normal' || s.content === '""' || s.position !== 'absolute') continue;
      const w = parseFloat(s.width), h = parseFloat(s.height), l = parseFloat(s.left), t = parseFloat(s.top);
      if (!(w > 4 && h > 4) || Number.isNaN(l)) continue;
      const er = el.getBoundingClientRect(), bl = parseFloat(getComputedStyle(el).borderLeftWidth) || 0, bt = parseFloat(getComputedStyle(el).borderTopWidth) || 0;
      const top = Number.isNaN(t) ? null : er.top + bt + t;
      const ib = { left: er.left + bl + l, right: er.left + bl + l + w, top: top ?? er.top, bottom: (top ?? er.top) + h };
      const own = lines.filter((x) => el.contains(x.el) && x.r.top < ib.bottom + 40 && x.r.bottom > ib.top - 40);
      // horizontal check is enough when top is auto: the icon lives on the first line
      const hit = own.find((x) => Math.min(x.r.right, ib.right) - Math.max(x.r.left, ib.left) > 3 && (top === null || area(x.r, ib) > 4));
      if (hit) out.push({ kind: 'icon', key: name(el) + pseudo, note: 'icon x ' + Math.round(ib.left) + '–' + Math.round(ib.right) + ', text starts x ' + Math.round(hit.r.left), box: box(er) });
    }
  }

  // contrast: text colour against the first opaque background behind it
  const rgb = (c) => (c.match(/[\d.]+/g) || []).map(Number);
  const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const bgOf = (el) => { for (let e = el; e; e = e.parentElement) { const s = getComputedStyle(e); if (s.backgroundImage !== 'none') return null; const c = rgb(s.backgroundColor); if (c.length >= 3 && (c[3] ?? 1) > 0.9) return c; } return rgb(getComputedStyle(document.body).backgroundColor); };
  const cseen = new Set();
  for (const { el } of lines) {
    if (cseen.has(el)) continue; cseen.add(el);
    const s = getComputedStyle(el), c = rgb(s.color); if ((c[3] ?? 1) < 0.5) continue;
    const bg = bgOf(el); if (!bg) continue;
    const [a, b] = [lum(c), lum(bg)].sort((x, y) => y - x), ratio = (a + 0.05) / (b + 0.05);
    if (ratio < 3) out.push({ kind: 'contrast', key: name(el), note: 'ratio ' + ratio.toFixed(2) + ' (' + s.color + ' on rgb(' + bg.slice(0, 3).join(', ') + '))', box: box(el.getBoundingClientRect()) });
  }

  // images that do not load
  const imgs = [...document.images].filter((i) => i.src && !i.src.startsWith('data:'));
  imgs.forEach((i) => { i.loading = 'eager'; });
  await Promise.all(imgs.map((i) => i.complete ? 0 : new Promise((r) => { i.onload = i.onerror = r; setTimeout(r, 6000); })));
  for (const img of imgs) if (img.complete && img.naturalWidth === 0)
    out.push({ kind: 'image', key: name(img), note: (img.currentSrc || img.src).split('?')[0], box: box(img.getBoundingClientRect()) });
  return out;
})()`;

const NO_MOTION = `*,*::before,*::after{animation:none!important;transition:none!important;animation-timeline:auto!important}`;

const profile = mkdtempSync(join(tmpdir(), 'verify-blog-audit-'));
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const finish = async () => { chrome.kill(); await sleep(500); rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); };

const groups = new Map();
try {
  const portFile = join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 100 && !existsSync(portFile); i++) await sleep(100);
  const port = readFileSync(portFile, 'utf8').split('\n')[0];
  const page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let id = 0; const pending = new Map(); const waiters = []; let consoleErrs = [];
  ws.addEventListener('message', ({ data }) => {
    const m = JSON.parse(data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
    if (m.method === 'Runtime.exceptionThrown') consoleErrs.push(m.params.exceptionDetails.exception?.description?.split('\n')[0] || m.params.exceptionDetails.text);
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') consoleErrs.push(`${m.params.entry.text} ${m.params.entry.url || ''}`.trim());
    if (m.method) waiters.filter((w) => w.method === m.method).forEach((w) => w.resolve(m));
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const n = ++id; pending.set(n, (m) => (m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result)));
    ws.send(JSON.stringify({ id: n, method, params }));
  });
  const once = (method) => new Promise((resolve) => waiters.push({ method, resolve }));
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'eval failed');
    return r.result.value;
  };
  await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable');

  for (const width of widths) for (const scheme of schemes) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 768 });
    await send('Emulation.setTouchEmulationEnabled', { enabled: width < 768, maxTouchPoints: 5 });
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }, { name: 'prefers-reduced-motion', value: 'reduce' }] });
    for (const url of pages) {
      consoleErrs = [];
      const loaded = once('Page.loadEventFired');
      await send('Page.navigate', { url });
      await Promise.race([loaded, sleep(8000)]);
      await evaluate(`document.head.insertAdjacentHTML('beforeend', '<style>${NO_MOTION}</style>'); document.fonts.ready.then(() => 1)`);
      await sleep(400);
      const where = `${decodeURIComponent(new URL(url).pathname)} @${width} ${scheme}`;
      let found = [];
      try { found = await evaluate(PROBE); } catch (e) { found = [{ kind: 'console', key: 'probe failed', note: String(e).slice(0, 200) }]; }
      for (const msg of [...new Set(consoleErrs)]) found.push({ kind: 'console', key: msg.replace(/\?[^\s]*/g, '').slice(0, 160), note: msg.replace(/\?[^\s]*/g, '') });
      for (const f of found) {
        const k = `${f.kind}|${f.key}`;
        if (!groups.has(k)) groups.set(k, { kind: f.kind, key: f.key, note: f.note, first: { url, width, scheme, box: f.box }, where: [] });
        groups.get(k).where.push(where);
      }
      process.stderr.write(found.length ? `${where}: ${found.length}\n` : '.');
    }
  }

  // one cropped screenshot per group, on the first page it showed up
  let n = 0;
  for (const g of groups.values()) {
    n += 1; g.shot = null;
    if (!g.first.box) continue;
    const { url, width, scheme, box } = g.first;
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 768 });
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }, { name: 'prefers-reduced-motion', value: 'reduce' }] });
    const loaded = once('Page.loadEventFired'); await send('Page.navigate', { url }); await Promise.race([loaded, sleep(8000)]);
    await evaluate(`document.head.insertAdjacentHTML('beforeend', '<style>${NO_MOTION}</style>'); document.fonts.ready.then(() => 1)`); await sleep(400);
    const pad = 60, x = Math.max(0, Math.min(box.x - pad, width - 1)), y = Math.max(0, box.y - pad);
    const clip = { x, y, width: Math.max(80, Math.min(width - x, box.w + pad * 2)), height: Math.max(80, Math.min(900, box.h + pad * 2)), scale: 1 };
    const shot = await send('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: true });
    g.shot = `${String(n).padStart(2, '0')}-${g.kind}.png`;
    writeFileSync(join(outDir, g.shot), Buffer.from(shot.data, 'base64'));
  }
} catch (e) { console.error(String(e)); }
await finish();

const list = [...groups.values()].sort((a, b) => b.where.length - a.where.length);
writeFileSync(join(outDir, 'findings.json'), JSON.stringify(list, null, 2));
console.error(`\n${list.length} groups → ${join(outDir, 'findings.json')}`);
for (const g of list) console.log(`${g.kind.padEnd(8)} ×${String(g.where.length).padStart(3)}  ${g.key}  — ${g.note}  [${g.shot || ''}]`);
