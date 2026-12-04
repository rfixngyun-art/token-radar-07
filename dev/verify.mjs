// Verify: run the build twice into two directories and compare every output
// byte for byte; check the board's shape the gate requires; check the
// dashboard's source fits the dossier's text cap. Usage:
//   node verify.mjs <snapshot.json> <out-a> <out-b>
// Exits non-zero on the first failure, so a passing run is a green light.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [snapshot, outA, outB] = process.argv.slice(2);
if (!snapshot || !outA || !outB) {
  console.error('usage: node verify.mjs <snapshot.json> <out-a> <out-b>');
  process.exit(2);
}
const here = fileURLToPath(new URL('..', import.meta.url));
const fail = (msg) => {
  console.error(`FAIL: ${msg}`);
  process.exit(1);
};
const ok = (msg) => console.log(`ok: ${msg}`);

const runBuild = (out) => {
  execFileSync('node', [join(here, 'main.ts'), '--input', snapshot, '--output', out], {
    env: { ...process.env, MAKEFUN_OUTPUT_DIR: out },
    stdio: 'pipe',
  });
};
runBuild(outA);
runBuild(outB);

const listFiles = (dir) => {
  const out = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else out.push(p.slice(dir.length + 1));
    }
  };
  walk(dir);
  return out.sort();
};
const filesA = listFiles(outA);
const filesB = listFiles(outB);
if (JSON.stringify(filesA) !== JSON.stringify(filesB)) fail(`output file lists differ: ${filesA.join(',')} vs ${filesB.join(',')}`);
for (const f of filesA) {
  const a = readFileSync(join(outA, f));
  const b = readFileSync(join(outB, f));
  if (!a.equals(b)) fail(`${f} differs between the two runs`);
}
ok(`two builds byte-identical (${filesA.length} files)`);

const board = JSON.parse(readFileSync(join(outA, 'board.json'), 'utf8'));
const rows = board.rows;
if (!Array.isArray(rows) || rows.length < 100 || rows.length > 4000) fail(`board has ${rows?.length} rows`);
const ranks = rows.map((r) => r.rank).sort((a, b) => a - b);
if (ranks.some((r, i) => r !== i + 1)) fail('ranks are not exactly 1..N');
for (let i = 1; i < rows.length; i++) {
  if (rows[i - 1].implied_value_usd < rows[i].implied_value_usd) fail(`implied value rises at rank ${rows[i].rank}`);
}
if (rows.some((r) => !Number.isInteger(r.implied_value_usd) || r.implied_value_usd < 1)) fail('an implied value is not a positive whole number');
const slugs = new Set(rows.map((r) => r.slug));
if (slugs.size !== rows.length) fail('a slug repeats');
const snap = JSON.parse(readFileSync(snapshot, 'utf8'));
const snapSlugs = new Set(snap.protocols.map((p) => p.slug));
for (const r of rows) if (!snapSlugs.has(r.slug)) fail(`row ${r.slug} is not a snapshot protocol`);
for (const w of snap.watchlist) if (!slugs.has(w)) fail(`watchlist slug ${w} is missing from the board`);
for (const r of rows) {
  if (!Array.isArray(r.farm_steps) || r.farm_steps.length < 3 || r.farm_steps.length > 12) fail(`${r.slug} has ${r.farm_steps?.length} farm steps`);
  for (const s of r.farm_steps) {
    const t = s.trim();
    if (t.length < 20 || t.length > 600) fail(`${r.slug} has a farm step ${t.length} characters long`);
  }
}
ok(`board: ${rows.length} rows, ranks 1..N, implied value non-increasing, watchlist covered, farm steps 3–12 x 20–600 chars`);

const dash = join(outA, 'dashboard');
const dashFiles = listFiles(dash);
if (!dashFiles.includes('index.html')) fail('dashboard has no index.html');
if (!dashFiles.some((f) => f.endsWith('.css'))) fail('dashboard has no .css');
if (!dashFiles.some((f) => f.endsWith('.js'))) fail('dashboard has no .js');
let dashBytes = 0;
for (const f of dashFiles) {
  const p = join(dash, f);
  dashBytes += statSync(p).size;
  const text = readFileSync(p, 'utf8');
  if (/https?:\/\//.test(text)) fail(`dashboard/${f} names an http(s) address`);
}
if (dashBytes > 4 * 1024 * 1024) fail(`dashboard is ${dashBytes} bytes, over 4 MiB`);
ok(`dashboard: ${dashFiles.length} files, ${dashBytes} bytes, no network addresses`);

const shots = readdirSync(join(outA, 'screenshots')).filter((n) => !n.startsWith('.')).sort();
if (shots.length < 3 || shots.length > 4) fail(`screenshots/ holds ${shots.length} images`);
for (const s of shots) {
  const b = readFileSync(join(outA, 'screenshots', s));
  if (b.length > 524_288) fail(`screenshots/${s} is ${b.length} bytes, over 512 KiB`);
  const png = b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
  const jpg = b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  if (!png && !jpg) fail(`screenshots/${s} is not a whole PNG or JPEG`);
}
ok(`screenshots: ${shots.length} images (${shots.join(', ')})`);

const dossier = readFileSync(join(outA, 'dossier.json'));
if (dossier.length > 1.5 * 1024 * 1024) fail(`dossier is ${dossier.length} bytes, over 1.5 MiB`);
const data = readFileSync(join(outA, 'data.js'), 'utf8');
if (!data.includes('window.RADAR')) fail('data.js does not set window.RADAR');
ok(`dossier ${dossier.length} bytes; data.js present`);
console.log('VERIFY: ALL CHECKS PASS');
