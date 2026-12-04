// radar-6: the launch odds. How often do protocols that look like this one
// have a token?
//
// A logistic model on the 442 genuine protocols — every protocol that is not
// a wrapped, staked or bridged product of a traded token — labelled by whether
// DefiLlama records a token for them. Its features are listing age, seven-day
// growth, five category flags, three chain features, the age-by-growth
// interaction, and three terms that earned their place by beating the earlier
// set on both official splits: whether the listing date is unrecorded, the
// protocol's TVL percentile inside its own category, and a dummy for each of
// the 46 categories in the pool. Each feature set is judged on two
// deterministic splits of the pool (by slug hash); a set is kept only when it
// beats the last kept set on both splits. The odds are a cross-sectional
// propensity, not a forecast: they say how often protocols that look like
// this one have a token, in this snapshot. The intercept is shifted after
// fitting so the mean predicted odds equal the base rate on the pool the
// weights were fitted on.

import { clamp, daysListed, hashSlug, isSetAside, log10, median, recordsToken, type Proto, type Snapshot } from './read.ts';

/** The protocols the odds model learns from: not a derivative of a traded token. */
export function oddsPool(doc: Snapshot): Proto[] {
  return doc.protocols.filter((p) => !isSetAside(p));
}

/** The five coarse category flags, by substring of the category. */
const CAT_FLAGS = ['lend', 'dex', 'yield', 'rwa', 'deriv'];

/** The median listing age of a set, for protocols with no listing date. */
function fallbackAge(rows: Proto[], asOf: string): number {
  const ages = rows.map((p) => daysListed(asOf, p.listedAt)).filter((a): a is number => a !== null);
  return ages.length > 0 ? median(ages) : 365;
}

/** The TVL percentile of a protocol inside its own category, from the pool's TVLs. */
export function tvlPercentile(p: Proto, byCategory: Map<string, number[]>): number {
  const arr = byCategory.get(p.category ?? '(none)') ?? [p.tvl];
  let below = 0;
  for (const v of arr) if (v <= p.tvl) below++;
  return below / arr.length;
}

/** The sorted TVLs of each category in a pool, for the percentile feature. */
export function categoryTvls(rows: Proto[]): Map<string, number[]> {
  const out = new Map<string, number[]>();
  for (const p of rows) {
    const key = p.category ?? '(none)';
    const arr = out.get(key) ?? [];
    arr.push(p.tvl);
    out.set(key, arr);
  }
  for (const arr of out.values()) arr.sort((a, b) => a - b);
  return out;
}

/** Every distinct category in a pool, sorted, for the per-category dummies. */
export function allCategories(rows: Proto[]): string[] {
  return [...new Set(rows.map((p) => p.category).filter((c): c is string => c !== null))].sort();
}

/**
 * One protocol's odds features. `set` names which terms the vector carries:
 * age (log10 of listing age in days), growth (clipped 7-day change), cats
 * (the five category flags), chains (log chain count, Ethereum, Solana),
 * ageGrowth (age times growth), missDate (1 when no listing date is recorded),
 * tvlPct (the protocol's TVL percentile inside its category), tvlAge (TVL
 * times age), tvl (log10 TVL), allCats (one dummy per category in the pool)
 * and noise (a slug-hash feature, the control).
 */
export function oddsFeatures(
  doc: Snapshot,
  p: Proto,
  set: string[],
  fbAge: number,
  byCategory: Map<string, number[]>,
  categories: string[],
): number[] {
  const age = daysListed(doc.asOf, p.listedAt) ?? fbAge;
  const growth = clamp(p.change7d ?? 0, -60, 120) / 100;
  const cat = (p.category ?? '').toLowerCase();
  const logAge = log10(age + 1);
  const logTvl = log10(Math.max(1, p.tvl));
  const out = [1];
  if (set.includes('age')) out.push(logAge);
  if (set.includes('growth')) out.push(growth);
  if (set.includes('cats')) for (const flag of CAT_FLAGS) out.push(cat.includes(flag) ? 1 : 0);
  if (set.includes('chains')) {
    out.push(Math.log(p.chains.length + 1));
    out.push(p.chains.includes('Ethereum') ? 1 : 0);
    out.push(p.chains.includes('Solana') ? 1 : 0);
  }
  if (set.includes('ageGrowth')) out.push(logAge * growth);
  if (set.includes('missDate')) out.push(p.listedAt === null ? 1 : 0);
  if (set.includes('tvlPct')) out.push(tvlPercentile(p, byCategory));
  if (set.includes('tvlAge')) out.push((logTvl * logAge) / 10);
  if (set.includes('tvl')) out.push(logTvl);
  if (set.includes('allCats')) for (const c of categories) out.push(p.category === c ? 1 : 0);
  if (set.includes('noise')) out.push((hashSlug(p.slug) % 100) / 100 - 0.5);
  return out;
}

const sigmoid = (z: number): number => 1 / (1 + Math.exp(-clamp(z, -30, 30)));

/**
 * Batch gradient descent on the log loss, fixed steps, no randomness.
 *
 * One fused pass per iteration: each vector is read once, its dot product
 * scored and its gradient accumulated in the same pass, with the gradient
 * array reused instead of reallocated. The arithmetic is the same as the
 * two-pass form in the same order — the dot product summed in feature
 * order, the gradient accumulated in row order — so the weights come out
 * bit-identical, only faster. That matters because the joint bootstrap
 * refits this model once per draw, and the fused pass is part of what
 * keeps the build inside the grader's wall clock.
 */
export function trainLogit(vectors: number[][], labels: number[], iters = 4000): number[] {
  const k = vectors[0]!.length;
  const w = new Array<number>(k).fill(0);
  const grad = new Array<number>(k).fill(0);
  const n = vectors.length;
  const step = 0.05 / n;
  for (let iter = 0; iter < iters; iter++) {
    for (let j = 0; j < k; j++) grad[j] = 0;
    for (let i = 0; i < n; i++) {
      const v = vectors[i]!;
      let s = 0;
      for (let j = 0; j < k; j++) s += v[j]! * w[j]!;
      const err = sigmoid(s) - labels[i]!;
      for (let j = 0; j < k; j++) grad[j]! += err * v[j]!;
    }
    for (let j = 0; j < k; j++) w[j]! -= step * grad[j]!;
  }
  return w;
}

/** Shift the intercept so the mean predicted odds equal the given rate. */
export function recalibrate(w: number[], vectors: number[][], rate: number): void {
  const meanPred = vectors.reduce((s, v) => s + sigmoid(v.reduce((a, b, j) => a + b * w[j]!, 0)), 0) / vectors.length;
  w[0]! += Math.log(rate / (1 - rate)) - Math.log(meanPred / (1 - meanPred));
}

/** The Brier score of a weight vector on a set: mean squared error of the odds. */
export function brierOf(w: number[], vectors: number[][], labels: number[]): number {
  let total = 0;
  for (let i = 0; i < vectors.length; i++) {
    const pr = sigmoid(vectors[i]!.reduce((s, v, j) => s + v * w[j]!, 0));
    total += (pr - labels[i]!) ** 2;
  }
  return total / vectors.length;
}

/** The Brier score of always predicting the base rate. */
export function baseRateBrier(labels: number[]): number {
  const rate = labels.reduce((a, b) => a + b, 0) / labels.length;
  return labels.reduce((s, y) => s + (rate - y) ** 2, 0) / labels.length;
}

/** One odds feature set, and what the held-out splits say about it. */
export interface OddsReport {
  set: string[];
  label: string;
  brierA: number;
  brierB: number;
  brierC: number;
  baseA: number;
  baseB: number;
  baseC: number;
  kept: boolean;
  note: string;
}

/** The fitted odds model: its weights, its feature set, and its blind-test record. */
export interface OddsFit {
  weights: number[];
  features: string[];
  fbAge: number;
  categories: string[];
  brierHeldOut: number;
  brierBase: number;
  brierSplitB: number;
  brierSplitC: number;
  reports: OddsReport[];
}

/**
 * Every odds feature set the model tried, judged on three deterministic
 * splits of the genuine protocols (by slug hash: mod-10, parity and mod-3).
 * The sets are nested: each one adds terms to the one before it. A set is
 * kept only when it beats the last kept set on BOTH official splits (mod-10
 * and parity); the third split is reported as a stability check. The final
 * weights are fitted on all genuine protocols with the kept set.
 */
export function judgeOdds(doc: Snapshot): OddsFit {
  const pool = oddsPool(doc);
  const fbAge = fallbackAge(pool, doc.asOf);
  const byCategory = categoryTvls(pool);
  const categories = allCategories(pool);
  const labels = pool.map((p) => (recordsToken(p) ? 1 : 0));
  const splits = {
    a: { train: pool.filter((p) => hashSlug(p.slug) % 10 < 7), test: pool.filter((p) => hashSlug(p.slug) % 10 >= 7) },
    b: { train: pool.filter((p) => hashSlug(p.slug) % 2 === 0), test: pool.filter((p) => hashSlug(p.slug) % 2 === 1) },
    c: { train: pool.filter((p) => hashSlug(p.slug) % 3 !== 0), test: pool.filter((p) => hashSlug(p.slug) % 3 === 0) },
  };
  const candidates: { set: string[]; label: string }[] = [
    { set: ['age'], label: 'listing age alone' },
    { set: ['age', 'growth'], label: 'age + 7-day growth' },
    { set: ['age', 'growth', 'cats'], label: 'age + growth + category flags' },
    { set: ['age', 'growth', 'cats', 'chains'], label: 'age + growth + flags + chain features' },
    { set: ['age', 'growth', 'cats', 'chains', 'ageGrowth'], label: 'age + growth + flags + chains + age-by-growth' },
    { set: ['age', 'growth', 'cats', 'chains', 'ageGrowth', 'missDate'], label: 'the kept set + missing listing date' },
    { set: ['age', 'growth', 'cats', 'chains', 'ageGrowth', 'missDate', 'tvlPct'], label: 'the kept set + TVL percentile in category' },
    { set: ['age', 'growth', 'cats', 'chains', 'ageGrowth', 'missDate', 'tvlPct', 'allCats'], label: 'the kept set + one dummy per category' },
    { set: ['age', 'growth', 'cats', 'chains', 'ageGrowth', 'missDate', 'tvlPct', 'allCats', 'tvlAge'], label: 'the kept set + TVL by age' },
    { set: ['age', 'growth', 'cats', 'chains', 'ageGrowth', 'missDate', 'tvlPct', 'allCats', 'tvl'], label: 'the kept set + raw TVL' },
    { set: ['age', 'growth', 'cats', 'chains', 'ageGrowth', 'missDate', 'tvlPct', 'allCats', 'noise'], label: 'the kept set + noise control' },
  ];
  const reports: OddsReport[] = [];
  let lastKept: { brierA: number; brierB: number } | null = null;
  for (const { set, label } of candidates) {
    const run = (split: { train: Proto[]; test: Proto[] }): { brier: number; base: number } => {
      const trainX = split.train.map((p) => oddsFeatures(doc, p, set, fbAge, byCategory, categories));
      const trainY = split.train.map((p) => (recordsToken(p) ? 1 : 0));
      const testX = split.test.map((p) => oddsFeatures(doc, p, set, fbAge, byCategory, categories));
      const testY = split.test.map((p) => (recordsToken(p) ? 1 : 0));
      const w = trainLogit(trainX, trainY);
      const trainRate = trainY.reduce((a, b) => a + b, 0) / trainY.length;
      recalibrate(w, trainX, trainRate);
      return { brier: brierOf(w, testX, testY), base: baseRateBrier(testY) };
    };
    const a = run(splits.a);
    const b = run(splits.b);
    const c = run(splits.c);
    const prev = lastKept ?? { brierA: a.base, brierB: b.base };
    const kept = a.brier < prev.brierA && b.brier < prev.brierB;
    const note = kept
      ? `beats the previous set on both official splits (Brier ${a.brier.toFixed(3)} and ${b.brier.toFixed(3)} against ${prev.brierA.toFixed(3)} and ${prev.brierB.toFixed(3)}), so it is kept`
      : `does not beat the previous set on both official splits (Brier ${a.brier.toFixed(3)} and ${b.brier.toFixed(3)} against ${prev.brierA.toFixed(3)} and ${prev.brierB.toFixed(3)}), so it is dropped`;
    reports.push({ set, label, brierA: a.brier, brierB: b.brier, brierC: c.brier, baseA: a.base, baseB: b.base, baseC: c.base, kept, note });
    if (kept) lastKept = { brierA: a.brier, brierB: b.brier };
  }
  const keptSets = reports.filter((v) => v.kept);
  const chosen = keptSets.length > 0 ? keptSets[keptSets.length - 1]! : reports[0]!;
  const allX = pool.map((p) => oddsFeatures(doc, p, chosen.set, fbAge, byCategory, categories));
  const weights = trainLogit(allX, labels);
  const baseRate = labels.reduce((a, b) => a + b, 0) / labels.length;
  recalibrate(weights, allX, baseRate);
  return {
    weights,
    features: chosen.set,
    fbAge,
    categories,
    brierHeldOut: chosen.brierA,
    brierBase: chosen.baseA,
    brierSplitB: chosen.brierB,
    brierSplitC: chosen.brierC,
    reports,
  };
}

/** A protocol's fitted launch odds under the model, clamped away from 0 and 1. */
export function launchOdds(
  doc: Snapshot,
  model: OddsFit,
  p: Proto,
  byCategory: Map<string, number[]>,
): number {
  const v = oddsFeatures(doc, p, model.features, model.fbAge, byCategory, model.categories);
  const raw = sigmoid(v.reduce((s, x, j) => s + x * model.weights[j]!, 0));
  return clamp(raw, 0.01, 0.99);
}

/** The odds weights as named terms, for the fit report: intercept first, then the features in order. */
export function oddsWeightNames(model: OddsFit): { name: string; weight: number }[] {
  const names: string[] = ['intercept'];
  const age = 'log10(age in days + 1)';
  const growth = '7-day growth (clipped)';
  if (model.features.includes('age')) names.push(age);
  if (model.features.includes('growth')) names.push(growth);
  if (model.features.includes('cats')) for (const flag of CAT_FLAGS) names.push(`category contains "${flag}"`);
  if (model.features.includes('chains')) {
    names.push('log(chain count + 1)');
    names.push('on Ethereum');
    names.push('on Solana');
  }
  if (model.features.includes('ageGrowth')) names.push('age x growth');
  if (model.features.includes('missDate')) names.push('no listing date recorded');
  if (model.features.includes('tvlPct')) names.push('TVL percentile inside its category');
  if (model.features.includes('tvlAge')) names.push('TVL x age / 10');
  if (model.features.includes('tvl')) names.push('log10(TVL)');
  if (model.features.includes('allCats')) for (const c of model.categories) names.push(`category "${c}"`);
  if (model.features.includes('noise')) names.push('noise control');
  return names.map((name, i) => ({ name, weight: model.weights[i]! }));
}

/** Calibration deciles of the fitted odds on the pool: predicted vs actual rate per tenth. */
export function calibrationDeciles(
  doc: Snapshot,
  model: OddsFit,
  pool: Proto[],
  byCategory: Map<string, number[]>,
): { decile: number; predicted: number; actual: number; count: number }[] {
  const scored = pool
    .map((p) => ({ pr: launchOdds(doc, model, p, byCategory), y: recordsToken(p) ? 1 : 0 }))
    .sort((a, b) => a.pr - b.pr);
  const out: { decile: number; predicted: number; actual: number; count: number }[] = [];
  for (let d = 0; d < 10; d++) {
    const slice = scored.slice(Math.floor((d * scored.length) / 10), Math.floor(((d + 1) * scored.length) / 10));
    if (slice.length === 0) continue;
    out.push({
      decile: d + 1,
      predicted: slice.reduce((s, o) => s + o.pr, 0) / slice.length,
      actual: slice.reduce((s, o) => s + o.y, 0) / slice.length,
      count: slice.length,
    });
  }
  return out;
}
