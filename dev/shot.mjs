// Screenshot driver: headless Chromium over CDP, one JPEG per page.
//   node shot.mjs <url> <out-file> [quality=80] [waitMs=1500] [width=1280] [height=900] [scrollSelector]
// The VM's Chromium needs the Hatch WebGL policy switches to start, and a
// fresh profile per run so two captures never share state. When a scroll
// selector is given, the page is scrolled to that element before the capture,
// so a shot can show the board, a detail view or a filtered view rather than
// only the top of the page.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const CHROME = '/opt/meta-chromium/chrome';
const POLICY = '/tmp/webgl-policy.txt';
const PORT = 9333;

const [url, out, qualityArg = '80', waitArg = '1500', widthArg = '1280', heightArg = '900', scrollSelector = ''] = process.argv.slice(2);
if (!url || !out) {
  console.error('usage: node shot.mjs <url> <out-file> [quality] [waitMs] [width] [height]');
  process.exit(2);
}
const quality = Number(qualityArg);
const waitMs = Number(waitArg);
const width = Number(widthArg);
const height = Number(heightArg);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const policySha = createHash('sha256').update(readFileSync(POLICY)).digest('hex');
const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage',
  `--user-data-dir=/tmp/chrome-shot-${process.pid}`,
  `--hatch-webgl-allowed-domains-file=${POLICY}`,
  `--hatch-webgl-allowed-domains-sha256=${policySha}`,
  `--remote-debugging-port=${PORT}`, '--remote-allow-origins=*',
  `--window-size=${width},${height}`, '--hide-scrollbars', 'about:blank',
], { stdio: ['ignore', 'ignore', 'inherit'] });

let ok = false;
try {
  let version = null;
  for (let i = 0; i < 40 && !version; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/version`);
      if (res.ok) version = await res.json();
    } catch { /* not up yet */ }
    if (!version) await sleep(250);
  }
  if (!version) throw new Error('chrome did not start');
  const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })).json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let nextId = 0;
  const pending = new Map();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id !== undefined && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
  };
  const call = (method, params = {}) => new Promise((resolve) => {
    const id = ++nextId;
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });
  await call('Page.enable');
  await call('Runtime.enable');
  await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await call('Page.navigate', { url });
  await sleep(waitMs);
  if (scrollSelector) {
    await call('Runtime.evaluate', {
      expression: `(() => { const el = document.querySelector(${JSON.stringify(scrollSelector)}); if (el) el.scrollIntoView({ block: 'start' }); return !!el; })()`,
      returnByValue: true,
    });
    await sleep(400);
  }
  const shot = await call('Page.captureScreenshot', { format: 'jpeg', quality });
  if (!shot.result?.data) throw new Error(`captureScreenshot returned no data: ${JSON.stringify(shot).slice(0, 300)}`);
  writeFileSync(out, Buffer.from(shot.result.data, 'base64'));
  console.log(`wrote ${out}`);
  ws.close();
  ok = true;
} finally {
  chrome.kill();
  await sleep(500);
}
process.exit(ok ? 0 : 1);
