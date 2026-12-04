// Token Radar, model radar-8 (Node 22, standard library only).
//
// Reads the sealed snapshot, fits the size curve and the launch odds on the
// snapshot's own traded protocols, ranks every rankable pre-token protocol by
// implied value, and writes the board, the dashboard data, the page, the
// screenshots and the dossier the scorer rebuilds.
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
//
// Outside the grader's container MAKEFUN_OUTPUT_DIR stands in for /output.
// The build runs twice over the dossier on purpose: the first pass learns the
// dossier's byte size, the second writes it into the dashboard data and
// rebuilds the dossier, which must come out byte-identical, because the
// dossier reads only dashboard/ and screenshots/ and neither changed.

import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSnapshot } from './lib/read.ts';
import { judgeValue } from './lib/value.ts';
import { judgeOdds } from './lib/odds.ts';
import { buildBoard } from './lib/build.ts';
import { boardProblem, buildData, dataScript } from './lib/data.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const TEXT_CAP = 65_536;
const NAME_OK = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** The value after `--flag`, `--flag=value`, or the fallback. */
function option(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  if (i >= 0 && i + 1 < process.argv.length) return process.argv[i + 1]!;
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq === undefined ? fallback : eq.slice(name.length + 3);
}

/** Copy a directory's regular files, skipping dot-names, and list what moved. */
function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const moved: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const src = join(from, name);
    if (!statSync(src).isFile()) continue;
    copyFileSync(src, join(to, name));
    moved.push(name);
  }
  return moved;
}

function die(message: string): never {
  process.stderr.write(`token radar: ${message}\n`);
  process.exit(1);
}

function run(): void {
  const inputFlag = option('input', '/input');
  const inputPath = inputFlag.endsWith('.json') ? inputFlag : join(inputFlag, 'snapshot.json');
  if (!existsSync(inputPath)) die(`no snapshot at ${inputPath}: pass --input <snapshot.json|directory> or mount the sealed /input`);
  const outDir = option('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

  const doc = readSnapshot(readFileSync(inputPath, 'utf8'));
  const value = judgeValue(doc);
  const odds = judgeOdds(doc);
  const board = buildBoard(doc, value, odds);
  const problem = boardProblem(board, doc);
  if (problem !== null) die(`the model wrote a board the gate refuses: ${problem}`);

  mkdirSync(outDir, { recursive: true });
  const boardRows = board.rows.map((r) => ({
    rank: r.rank,
    slug: r.slug,
    name: r.name,
    category: r.category,
    chains: r.chains,
    tvl_usd: r.tvl,
    change_7d: r.growth,
    age_days: r.ageDays,
    listed_at: r.listedAt,
    implied_value_usd: r.implied,
    implied_lo_usd: r.impliedLo,
    implied_hi_usd: r.impliedHi,
    fitted_value_usd: r.fitted,
    launch_odds: r.odds,
    expected_airdrop_usd: Math.round(r.expected * 100) / 100,
    rank_lo: r.rankLo,
    rank_hi: r.rankHi,
    prob_top10: Math.round(r.probTop10 * 1000) / 1000,
    prob_top50: Math.round(r.probTop50 * 1000) / 1000,
    peers: r.peers.map((p) => ({
      slug: p.slug,
      name: p.name,
      tvl_usd: p.tvl,
      mcap_usd: p.mcap,
      mcap_per_tvl: Math.round(p.ratio * 1e6) / 1e6,
    })),
    verdict: r.verdict,
    gas_stable: r.gasStable,
    min_capital_usd: r.minCapitalUsd,
    waterfall: r.waterfall,
    tiers: r.tiers.map((t) => ({
      capital_usd: t.capitalUsd,
      tbill_usd: Math.round(t.tbillUsd * 100) / 100,
      net_usd: Math.round(t.netUsd * 100) / 100,
      net_per_hour_usd: Math.round(t.netPerHourUsd * 100) / 100,
      verdict: t.verdict,
      beats_tbill: t.beatsTbill,
    })),
    farm_steps: r.steps,
    derivation: r.derivation,
    counterfactuals: r.counterfactuals,
  }));
  writeFileSync(join(outDir, 'board.json'), `${JSON.stringify({ rows: boardRows })}\n`);

  const data = buildData(doc, board);
  // The dashboard's integrity strip shows the board's hash, so the page can
  // prove the rows it renders are the rows the model wrote.
  data.boardSha256 = createHash('sha256').update(JSON.stringify(data.rows)).digest('hex');
  writeFileSync(join(outDir, 'data.js'), dataScript(data));

  const pageFiles = copyFiles(join(here, 'dashboard'), join(outDir, 'dashboard'));
  const shotFiles = copyFiles(join(here, 'screenshots'), join(outDir, 'screenshots'));
  if (shotFiles.length < 3) die(`screenshots/ holds ${shotFiles.length} image${shotFiles.length === 1 ? '' : 's'}: hand in 3, the board, a detail view and a filtered view`);
  for (const name of shotFiles) {
    if (!NAME_OK.test(name)) die(`screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters`);
  }

  const caps = { text_max_bytes: TEXT_CAP, screenshots: { max: 4, max_bytes: 524_288 }, dashboard: { max_files: 400, max_bytes: 4_194_304 } };
  const first = buildDossier(outDir, caps);
  writeFileSync(join(outDir, 'dossier.json'), first);

  // Second pass: the dossier's byte size goes into the dashboard data, and
  // the dossier is rebuilt. It reads only dashboard/ and screenshots/, which
  // did not change, so the rebuild must be byte-identical to the first pass.
  data.dossierBytes = Buffer.byteLength(first, 'utf8');
  writeFileSync(join(outDir, 'data.js'), dataScript(data));
  const second = buildDossier(outDir, caps);
  writeFileSync(join(outDir, 'dossier.json'), second);
  if (!Buffer.from(second).equals(Buffer.from(first))) die('the dossier changed between passes: the build is not deterministic');

  const v = data.verdictCounts;
  process.stdout.write(
    `token radar: ${doc.protocols.length} protocols, ${doc.watchlist.length} on the watchlist, ${board.rows.length} rows ranked, ${board.counts.setAside} set aside, ${board.counts.livePriced} live priced, ${board.counts.liveUnpriced} live unpriced\n` +
      `token radar: value blind miss x${value.loo.toFixed(2)} leave-one-out, x${value.walkForward.toFixed(2)} walk-forward (starter x${value.starter.loo.toFixed(2)}, x${value.starter.walkForward.toFixed(2)}); odds held-out Brier ${odds.brierHeldOut.toFixed(4)} vs base ${odds.brierBase.toFixed(4)}\n` +
      `token radar: split-luck audit over ${value.luck.draws} random 80/20 splits: curve min x${value.luck.bendMin.toFixed(2)}, p10 x${value.luck.bendP10.toFixed(2)}, median x${value.luck.bendMedian.toFixed(2)}, p90 x${value.luck.bendP90.toFixed(2)}, max x${value.luck.bendMax.toFixed(2)}; ${(value.luck.bendShareLe234 * 100).toFixed(1)}% of splits read x2.34 or better\n` +
      `token radar: P10–P90 coverage audit: the interval held the actual market cap on ${value.coverage.covered} of ${value.coverage.n} traded tokens left out one at a time (${(value.coverage.coverage * 100).toFixed(1)}% coverage; residual 10th/90th percentiles ${value.coverage.q10.toFixed(3)} / ${value.coverage.q90.toFixed(3)} in log10)\n` +
      `token radar: farm verdicts ${v.farm} farm, ${v.thin} thin, ${v.skip} skip; board sha256 ${data.boardSha256.slice(0, 16)}..., dossier ${data.dossierBytes} bytes\n` +
      `token radar: wrote ${join(outDir, 'board.json')}, ${join(outDir, 'data.js')}, ${join(outDir, 'dashboard')} (${pageFiles.length} files), ${join(outDir, 'screenshots')} (${shotFiles.length} images) and ${join(outDir, 'dossier.json')}\n`,
  );
}

run();
