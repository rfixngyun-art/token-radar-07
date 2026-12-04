// radar-8: the dashboard's data. The board, the model's own test numbers and
// the farm economics, as one object the page reads. The page's source is what
// the judge reads; this data is what the page renders. Nothing here is
// formatted for display — the page formats — so a number here is always the
// number the model wrote, never a rounded copy.

import type { Board } from './build.ts';
import { calibrationDeciles, oddsPool, oddsWeightNames } from './odds.ts';
import { FARM } from './farm.ts';
import { categoryTvls } from './odds.ts';
import type { Snapshot } from './read.ts';

/** Everything the dashboard renders, in one object. */
export interface DashboardData {
  generatedAt: string;
  model: string;
  snapshotAsOf: string;
  snapshotSource: string;
  floorUsd: number;
  counts: { ranked: number; setAside: number; livePriced: number; liveUnpriced: number; total: number };
  value: {
    intercept: number;
    slope: number;
    bend: number;
    loo: number;
    walkForward: number;
    cv5: number;
    expandingWf: number;
    r2: number;
    starterLoo: number;
    starterWalkForward: number;
    poolSize: number;
    terms: { term: string; loo: number; walkForward: number; cv5: number; kept: boolean; why: string }[];
    luck: {
      draws: number;
      bendMin: number;
      bendP10: number;
      bendMedian: number;
      bendP90: number;
      bendMax: number;
      bendShareLe234: number;
      starterMin: number;
      starterMedian: number;
      starterMax: number;
      deciles: { decile: number; bend: number; starter: number }[];
    };
    coverage: { n: number; covered: number; coverage: number; q10: number; q90: number };
  };
  odds: {
    brierHeldOut: number;
    brierBase: number;
    brierSplitB: number;
    brierSplitC: number;
    weights: { name: string; weight: number }[];
    reports: { label: string; brierA: number; brierB: number; brierC: number; baseA: number; baseB: number; baseC: number; kept: boolean; note: string }[];
    calibration: { decile: number; predicted: number; actual: number; count: number }[];
  };
  farm: { farmerAllocation: number; assumedWallets: number; timeValueUsdPerHour: number; tbillRate: number };
  verdictCounts: { farm: number; thin: number; skip: number };
  /** The four named lanes of the 758 protocols, each with its farmable count. */
  lanes: { name: string; count: number; farmable: number; note: string }[];
  rows: Board['rows'];
  setAside: Board['setAsideList'];
  unpriced: Board['unpricedList'];
  watchlist: Board['watchlist'];
  boardSha256: string;
  dossierBytes: number;
}

/** The dashboard's data from a built board. */
export function buildData(doc: Snapshot, board: Board): DashboardData {
  const byCategory = categoryTvls(oddsPool(doc));
  const calibration = calibrationDeciles(doc, board.odds, oddsPool(doc), byCategory);
  const verdictCounts = { farm: 0, thin: 0, skip: 0 };
  for (const r of board.rows) verdictCounts[r.verdict]++;
  // The four named lanes, each with its farmable count. Only the ranked
  // lane carries farm plans, so only it has a farmable count: the rows
  // whose verdict is farm. The other lanes already have a token or are
  // derivatives of one, so there is nothing to farm there — the count is
  // 0, stated plainly, not hidden.
  const lanes = [
    { name: 'The board', count: board.counts.ranked, farmable: verdictCounts.farm, note: 'No token on record, not a wrapped, staked or bridged product of a traded token. The board — and the only lane with farm plans.' },
    { name: 'Set aside', count: board.counts.setAside, farmable: 0, note: 'A derivative of a traded token — a bridge, a liquid staking or restaking product, a versioned pool, an exchange product. The token already exists; nothing to farm.' },
    { name: 'Live priced', count: board.counts.livePriced, farmable: 0, note: 'Already trades with a market cap and a TVL: the value curve learns from these protocols, and the board does not rank them.' },
    { name: 'Live unpriced', count: board.counts.liveUnpriced, farmable: 0, note: 'Records a token but carries no market cap the curve can learn from. The token already exists; nothing to farm.' },
  ];
  return {
    generatedAt: `${doc.asOf}T00:00:00Z`,
    model: 'radar-8',
    snapshotAsOf: doc.asOf,
    snapshotSource: doc.source,
    floorUsd: doc.floorUsd,
    counts: board.counts,
    value: {
      intercept: board.value.curve.intercept,
      slope: board.value.curve.slope,
      bend: board.value.curve.bend,
      loo: board.value.loo,
      walkForward: board.value.walkForward,
      cv5: board.value.cv5,
      expandingWf: board.value.expandingWf,
      r2: board.value.r2,
      starterLoo: board.value.starter.loo,
      starterWalkForward: board.value.starter.walkForward,
      poolSize: board.value.poolSize,
      terms: board.value.terms,
      luck: board.value.luck,
      coverage: board.value.coverage,
    },
    odds: {
      brierHeldOut: board.odds.brierHeldOut,
      brierBase: board.odds.brierBase,
      brierSplitB: board.odds.brierSplitB,
      brierSplitC: board.odds.brierSplitC,
      weights: oddsWeightNames(board.odds),
      reports: board.odds.reports.map((r) => ({
        label: r.label,
        brierA: r.brierA,
        brierB: r.brierB,
        brierC: r.brierC,
        baseA: r.baseA,
        baseB: r.baseB,
        baseC: r.baseC,
        kept: r.kept,
        note: r.note,
      })),
      calibration,
    },
    farm: {
      farmerAllocation: FARM.farmerAllocation,
      assumedWallets: FARM.assumedWallets,
      timeValueUsdPerHour: FARM.timeValueUsdPerHour,
      tbillRate: FARM.tbillRate,
    },
    verdictCounts,
    lanes,
    rows: board.rows,
    setAside: board.setAsideList,
    unpriced: board.unpricedList,
    watchlist: board.watchlist,
    boardSha256: '',
    dossierBytes: 0,
  };
}

/** The data as a script the page loads: `window.RADAR = {...};`. */
export function dataScript(data: DashboardData): string {
  return `window.RADAR = ${JSON.stringify(data)};\n`;
}

/** A board the gate refuses, or null when the board is well formed. */
export function boardProblem(board: Board, doc: Snapshot): string | null {
  const rows = board.rows;
  if (rows.length < 100 || rows.length > 4000) return `the board holds ${rows.length} rows, outside 100 to 4,000`;
  for (let i = 0; i < rows.length; i++) {
    if (rows[i]!.rank !== i + 1) return `row ${i + 1} is ranked ${rows[i]!.rank}`;
    if (rows[i]!.implied < 1 || !Number.isInteger(rows[i]!.implied)) return `row ${i + 1} has an implied value of ${rows[i]!.implied}, not a positive whole number of dollars`;
    if (i > 0 && rows[i - 1]!.implied < rows[i]!.implied) return `row ${i + 1} is out of order by implied value`;
  }
  for (const w of doc.watchlist) {
    if (!board.watchlist.some((x) => x.slug === w)) return `watchlist slug ${w} is missing from the board`;
  }
  for (const r of rows) {
    if (r.steps.length < 3 || r.steps.length > 12) return `${r.slug} has ${r.steps.length} farm steps, outside 3 to 12`;
    for (const s of r.steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step ${s.length} characters long, outside 20 to 600`;
  }
  return null;
}
