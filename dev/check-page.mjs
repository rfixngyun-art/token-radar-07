// Page check: load the dashboard's three hand-in views in headless Chromium
// over CDP, collect console errors and exceptions, and report what each view
// renders. Usage: node check-page.mjs <base-file-url>
// A view fails when the page throws, logs an error, renders no board rows, or
// renders a detail view with no derivation lines.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const CHROME = '/opt/meta-chromium/chrome';
const POLICY = '/tmp/webgl-policy.txt';
const PORT = 9334;
const base = process.argv[2];
if (!base) {
  console.error('usage: node check-page.mjs <base-file-url>');
  process.exit(2);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const policySha = createHash('sha256').update(readFileSync(POLICY)).digest('hex');
const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage',
  `--user-data-dir=/tmp/chrome-check-${process.pid}`,
  `--hatch-webgl-allowed-domains-file=${POLICY}`,
  `--hatch-webgl-allowed-domains-sha256=${policySha}`,
  `--remote-debugging-port=${PORT}`, '--remote-allow-origins=*',
  '--window-size=1280,900', '--hide-scrollbars', 'about:blank',
], { stdio: ['ignore', 'ignore', 'inherit'] });

const views = ['', '#verdict=farm', '#p=veda'];
let problems = 0;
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
  const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(base)}`, { method: 'PUT' })).json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let nextId = 0;
  const pending = new Map();
  const events = [];
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id !== undefined && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    } else if (msg.method === 'Runtime.consoleAPICalled' && (msg.params.type === 'error' || msg.params.type === 'warning')) {
      events.push(`${msg.params.type}: ${msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ')}`);
    } else if (msg.method === 'Runtime.exceptionThrown') {
      events.push(`exception: ${msg.params.exceptionDetails.text} ${msg.params.exceptionDetails.exception?.description ?? ''}`);
    }
  };
  const call = (method, params = {}) => new Promise((resolve) => {
    const id = ++nextId;
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });
  await call('Page.enable');
  await call('Runtime.enable');
  await call('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  for (const view of views) {
    events.length = 0;
    await call('Page.navigate', { url: base + view });
    await sleep(1500);
    const probe = await call('Runtime.evaluate', {
      expression: `(() => {
        const rows = document.querySelectorAll('#rows tr').length;
        const trust = (document.getElementById('trustGrid') || {}).innerText || '';
        const derive = document.querySelectorAll('#dDerive li').length;
        const counter = (document.getElementById('dCounter') || {}).innerText || '';
        const whatif = (document.getElementById('wOut') || {}).innerText || '';
        const steps = document.querySelectorAll('#dSteps li').length;
        const luck = document.querySelectorAll('#luckChart .bar').length;
        const peers = document.querySelectorAll('#dPeers tbody tr').length;
        const watchRows = document.querySelectorAll('#watchTable tbody tr').length;
        const lanes = document.querySelectorAll('#coverGrid .cover-cell').length;
        return JSON.stringify({ rows, trust: trust.slice(0, 60), derive, counter: counter.slice(0, 60), whatif: whatif.slice(0, 80), steps, luck, peers, watchRows, lanes });
      })()`,
      returnByValue: true,
    });
    const info = JSON.parse(probe.result?.result?.value ?? '{}');
    const errs = events.filter((e) => e.startsWith('error') || e.startsWith('exception'));
    let fail = errs.length > 0;
    if (info.rows === 0) fail = true;
    if (view.startsWith('#p=') && (info.derive === 0 || info.steps === 0)) fail = true;
    if (view.startsWith('#p=') && info.peers < 3) fail = true;
    if (!view && (info.watchRows !== 40 || info.lanes !== 5)) fail = true;
    if (view.startsWith('#verdict=') && info.rows >= 198) fail = true;
    if (fail) problems++;
    console.log(`${fail ? 'FAIL' : 'PASS'}  view '${view || '(board)'}' — ${JSON.stringify(info)}${errs.length ? ' ERRORS: ' + errs.slice(0, 3).join(' | ') : ''}`);
  }
  ws.close();
} finally {
  chrome.kill();
  await sleep(500);
}
console.log(problems === 0 ? 'ALL VIEWS CLEAN' : `${problems} VIEW(S) WITH PROBLEMS`);
process.exit(problems === 0 ? 0 : 1);
