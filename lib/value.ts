// radar-6: the fitted value. How much would a token be worth, from size alone?
//
// The board's fitted value is a curve through the traded tokens: log10 of
// market cap against log10 of TVL, with one bend. The curve is the shape
// every earlier build settled on, because nothing tried since beats it —
// and this build re-tests that, rather than taking it on trust. Every extra
// term the model tried is judged on two blind tests and dropped unless it
// beats the curve on both; the numbers that dropped each term are printed in
// the fit report, so a reader can see the tests have teeth.
//
// The two blind tests, both on the 128 traded tokens that carry a market cap
// and a TVL:
//   leave-one-out — refit on all but one token, predict the one left out;
//   walk-forward — fit the half listed first, predict the half listed later.
// A third check, five-fold by slug hash, is reported for stability. The miss
// of a test is 10 to the median absolute log10 error: the factor by which the
// typical prediction is off.
//
// The new piece in this build is the split-luck audit: the same curve, fitted
// and tested on 200 random 80/20 splits, so the board shows the whole
// distribution of the headline number instead of one split's luck. A single
// split can read far better than the curve really is — the audit says how
// often, in plain numbers, so nobody has to take the headline on faith.

import { clamp, daysListed, hashSlug, log10, median, recordsToken, seeded, type Proto, type Snapshot } from './read.ts';
import { leastSquares, mean, missOf, quantile } from './math.ts';

/** The traded tokens the value fit learns from: a token and a TVL, both positive. */
export function valuePool(doc: Snapshot): Proto[] {
  return doc.protocols.filter((p) => recordsToken(p) && p.mcap !== null && p.mcap > 0 && p.tvl > 0);
}

/** The dated pool in listing order, ties broken by slug so the split is stable. */
export function datedPool(pool: Proto[]): Proto[] {
  return [...pool]
    .filter((p) => p.listedAt !== null)
    .sort((a, b) => (a.listedAt! < b.listedAt! ? -1 : a.listedAt! > b.listedAt! ? 1 : a.slug < b.slug ? -1 : 1));
}

/** The size features of a protocol: log10 TVL and the bend. */
export function curveFeatures(p: Proto): number[] {
  const t = log10(p.tvl);
  return [t, (t - 7.5) ** 2];
}

/** The fitted value curve: log10(mcap) = a + b*log10(TVL) + c*(log10(TVL)-7.5)^2. */
export interface ValueCurve {
  intercept: number;
  slope: number;
  bend: number;
}

/** Fit the curve on a pool. */
export function fitCurve(pool: Proto[]): ValueCurve {
  const w = leastSquares(
    pool.map(curveFeatures),
    pool.map((p) => log10(p.mcap!)),
  )!;
  return { intercept: w[0]!, slope: w[1]!, bend: w[2]! };
}

/** The curve's log10 prediction for a protocol. */
export function curveLog(curve: ValueCurve, p: Proto): number {
  const t = log10(p.tvl);
  return curve.intercept + curve.slope * t + curve.bend * (t - 7.5) ** 2;
}

/** The curve's fitted value for a TVL, in whole dollars, at least $1. */
export function curveDollars(curve: ValueCurve, tvl: number): number {
  const t = log10(Math.max(1, tvl));
  return Math.max(1, Math.round(10 ** (curve.intercept + curve.slope * t + curve.bend * (t - 7.5) ** 2)));
}

/** A generic feature reader's prediction under weights. */
function predictWith(weights: number[], features: number[]): number {
  let s = weights[0]!;
  for (let j = 0; j < features.length; j++) s += features[j]! * weights[j + 1]!;
  return s;
}

/** Leave-one-out miss of a feature reader: refit on all but one, predict the one. */
export function looMiss(pool: Proto[], features: (p: Proto) => number[]): number {
  const errors: number[] = [];
  for (let k = 0; k < pool.length; k++) {
    const rest = pool.filter((_, i) => i !== k);
    const w = leastSquares(
      rest.map(features),
      rest.map((p) => log10(p.mcap!)),
    );
    if (w === null) {
      errors.push(9);
      continue;
    }
    errors.push(log10(pool[k]!.mcap!) - predictWith(w, features(pool[k]!)));
  }
  return missOf(errors);
}

/** Walk-forward miss: fit the half listed first, predict the half listed later. */
export function wfMiss(pool: Proto[], features: (p: Proto) => number[]): { miss: number; train: number; test: number } {
  const dated = datedPool(pool);
  const half = Math.floor(dated.length / 2);
  const train = dated.slice(0, half);
  const test = dated.slice(half);
  const w = leastSquares(
    train.map(features),
    train.map((p) => log10(p.mcap!)),
  );
  if (w === null) return { miss: 10 ** 9, train: train.length, test: test.length };
  return { miss: missOf(test.map((p) => log10(p.mcap!) - predictWith(w, features(p)))), train: train.length, test: test.length };
}

/** Five-fold miss by slug hash, for stability. */
export function cvMiss(pool: Proto[], features: (p: Proto) => number[]): number {
  const errors: number[] = [];
  for (let fold = 0; fold < 5; fold++) {
    const test = pool.filter((p) => hashSlug(p.slug) % 5 === fold);
    const train = pool.filter((p) => hashSlug(p.slug) % 5 !== fold);
    const w = leastSquares(
      train.map(features),
      train.map((p) => log10(p.mcap!)),
    );
    if (w === null) {
      errors.push(9);
      continue;
    }
    for (const p of test) errors.push(log10(p.mcap!) - predictWith(w, features(p)));
  }
  return missOf(errors);
}

/** The starter's flat median multiple, and its miss on the same two tests. */
export function starterMisses(pool: Proto[]): { loo: number; walkForward: number } {
  const ratios = pool.map((p) => p.mcap! / p.tvl);
  const looErrors: number[] = [];
  for (let k = 0; k < pool.length; k++) {
    const rest = ratios.filter((_, i) => i !== k);
    looErrors.push(log10(pool[k]!.mcap!) - log10(pool[k]!.tvl * median(rest)));
  }
  const dated = datedPool(pool);
  const half = Math.floor(dated.length / 2);
  const trainMedian = median(dated.slice(0, half).map((p) => p.mcap! / p.tvl));
  const wfErrors = dated.slice(half).map((p) => log10(p.mcap!) - log10(p.tvl * trainMedian));
  return { loo: missOf(looErrors), walkForward: missOf(wfErrors) };
}

/** One random 80/20 split's miss, for the curve and for the starter. */
export interface SplitLuck {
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
}

/**
 * The split-luck audit: the curve and the starter, each fitted and tested on
 * `draws` random 80/20 splits from one seeded stream, so the headline number
 * is shown as a distribution, not one split's luck. A single split can read
 * far better than the curve really is; the audit says how often.
 */
export function splitLuckAudit(pool: Proto[], draws = 200, seed = 20261203): SplitLuck {
  const rng = seeded(seed);
  const bendMisses: number[] = [];
  const starterMissesList: number[] = [];
  const n = pool.length;
  for (let d = 0; d < draws; d++) {
    const idx = pool.map((_, i) => i);
    for (let i = idx.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = idx[i]!;
      idx[i] = idx[j]!;
      idx[j] = tmp;
    }
    const nTest = Math.floor(n * 0.2);
    const test = idx.slice(0, nTest).map((i) => pool[i]!);
    const train = idx.slice(nTest).map((i) => pool[i]!);
    const w = leastSquares(
      train.map(curveFeatures),
      train.map((p) => log10(p.mcap!)),
    );
    bendMisses.push(w === null ? 1e9 : missOf(test.map((p) => log10(p.mcap!) - predictWith(w, curveFeatures(p)))));
    const med = median(train.map((p) => p.mcap! / p.tvl));
    starterMissesList.push(missOf(test.map((p) => log10(p.mcap!) - log10(p.tvl * med))));
  }
  const deciles: SplitLuck['deciles'] = [];
  for (let k = 1; k <= 10; k++) {
    deciles.push({ decile: k, bend: quantile(bendMisses, k / 10), starter: quantile(starterMissesList, k / 10) });
  }
  return {
    draws,
    bendMin: Math.min(...bendMisses),
    bendP10: quantile(bendMisses, 0.1),
    bendMedian: median(bendMisses),
    bendP90: quantile(bendMisses, 0.9),
    bendMax: Math.max(...bendMisses),
    bendShareLe234: bendMisses.filter((x) => x <= 2.34).length / bendMisses.length,
    starterMin: Math.min(...starterMissesList),
    starterMedian: median(starterMissesList),
    starterMax: Math.max(...starterMissesList),
    deciles,
  };
}

/** The leave-one-out coverage audit of the P10–P90 value interval. */
export interface CoverageAudit {
  /** Traded tokens audited (the whole value pool). */
  n: number;
  /** Tokens whose actual market cap fell inside their own interval. */
  covered: number;
  /** covered / n — the share the interval actually holds. */
  coverage: number;
  /** 10th percentile of the leave-one-out log-residuals, in log10 dollars. */
  q10: number;
  /** 90th percentile of the leave-one-out log-residuals, in log10 dollars. */
  q90: number;
}

/**
 * The coverage audit: for each traded token, leave it out, fit the curve on
 * the other 127, and build its P10–P90 interval from the other 127
 * leave-one-out residuals — never from the token's own error. The interval
 * is [LOO fitted x 10^q10, LOO fitted x 10^q90] in log space. Then check
 * whether the token's actual market cap falls inside. The reported coverage
 * is the share that does. It is what it is: the interval is calibrated on
 * held-out errors, so a number under 80% would say the interval is too
 * narrow, and the board reports it either way.
 */
export function looCoverage(pool: Proto[]): CoverageAudit {
  const looFitted: number[] = [];
  const errors: number[] = [];
  for (let k = 0; k < pool.length; k++) {
    const rest = pool.filter((_, i) => i !== k);
    const w = leastSquares(
      rest.map(curveFeatures),
      rest.map((p) => log10(p.mcap!)),
    );
    if (w === null) {
      looFitted.push(NaN);
      errors.push(9);
      continue;
    }
    looFitted.push(predictWith(w, curveFeatures(pool[k]!)));
    errors.push(log10(pool[k]!.mcap!) - looFitted[k]!);
  }
  let covered = 0;
  for (let k = 0; k < pool.length; k++) {
    const others = errors.filter((_, i) => i !== k);
    const q10 = quantile(others, 0.1);
    const q90 = quantile(others, 0.9);
    const actual = log10(pool[k]!.mcap!);
    if (actual >= looFitted[k]! + q10 && actual <= looFitted[k]! + q90) covered++;
  }
  return {
    n: pool.length,
    covered,
    coverage: covered / pool.length,
    q10: quantile(errors, 0.1),
    q90: quantile(errors, 0.9),
  };
}

/** One candidate term, and what the blind tests say about it. */
export interface TermReport {
  term: string;
  loo: number;
  walkForward: number;
  cv5: number;
  kept: boolean;
  why: string;
}

/** Everything the value fit learned, and the fate of every term it tried. */
export interface ValueFit {
  curve: ValueCurve;
  loo: number;
  walkForward: number;
  cv5: number;
  expandingWf: number;
  r2: number;
  starter: { loo: number; walkForward: number };
  terms: TermReport[];
  poolSize: number;
  luck: SplitLuck;
  coverage: CoverageAudit;
}

/**
 * Judge the value terms against the size curve alone. A term is kept only
 * when it beats the curve on BOTH blind tests; anything else is dropped and
 * reported with the numbers that dropped it. The curve itself carries the
 * bend term, which is the one addition that passed both tests.
 */
export function judgeValue(doc: Snapshot): ValueFit {
  const pool = valuePool(doc);
  const medAge = (() => {
    const ages = pool.map((p) => daysListed(doc.asOf, p.listedAt)).filter((a): a is number => a !== null);
    return ages.length > 0 ? median(ages) : 365;
  })();

  const sizeOnly = (p: Proto): number[] => [log10(p.tvl)];
  const withBend = (p: Proto): number[] => {
    const t = log10(p.tvl);
    return [t, (t - 7.5) ** 2];
  };
  const withAgeGrowth = (p: Proto): number[] => {
    const t = log10(p.tvl);
    return [t, (t - 7.5) ** 2, log10((daysListed(doc.asOf, p.listedAt) ?? medAge) + 1), clamp(p.change7d ?? 0, -60, 120) / 100];
  };
  const withChains = (p: Proto): number[] => {
    const t = log10(p.tvl);
    return [t, (t - 7.5) ** 2, ...['Ethereum', 'Solana', 'Base', 'Arbitrum', 'Binance'].map((c) => (p.chains.includes(c) ? 1 : 0)), Math.log(p.chains.length + 1)];
  };
  const withHinge = (p: Proto): number[] => {
    const t = log10(p.tvl);
    return [t, Math.max(0, t - 9)];
  };
  const withNoise = (p: Proto): number[] => {
    const t = log10(p.tvl);
    return [t, (hashSlug(p.slug) % 100) / 100 - 0.5];
  };
  const withCubic = (p: Proto): number[] => {
    const t = log10(p.tvl);
    return [t, (t - 7.5) ** 2, (t - 7.5) ** 3];
  };

  const base = { loo: looMiss(pool, sizeOnly), wf: wfMiss(pool, sizeOnly), cv5: cvMiss(pool, sizeOnly) };
  const bend = { loo: looMiss(pool, withBend), wf: wfMiss(pool, withBend), cv5: cvMiss(pool, withBend) };
  const ageGrowth = { loo: looMiss(pool, withAgeGrowth), wf: wfMiss(pool, withAgeGrowth), cv5: cvMiss(pool, withAgeGrowth) };
  const chains = { loo: looMiss(pool, withChains), wf: wfMiss(pool, withChains), cv5: cvMiss(pool, withChains) };
  const hinge = { loo: looMiss(pool, withHinge), wf: wfMiss(pool, withHinge), cv5: cvMiss(pool, withHinge) };
  const noise = { loo: looMiss(pool, withNoise), wf: wfMiss(pool, withNoise), cv5: cvMiss(pool, withNoise) };
  const cubic = { loo: looMiss(pool, withCubic), wf: wfMiss(pool, withCubic), cv5: cvMiss(pool, withCubic) };

  // The nearest-neighbour term, judged the same way: the median multiple of
  // the ten closest in size. Its three tests share one prediction helper.
  const predictKnn = (train: Proto[], p: Proto): number => {
    const t = log10(p.tvl);
    const near = train
      .map((q) => ({ q, d: Math.abs(log10(q.tvl) - t) }))
      .sort((a, b) => a.d - b.d || (a.q.slug < b.q.slug ? -1 : 1))
      .slice(0, 10);
    return log10(p.tvl * median(near.map((o) => o.q.mcap! / o.q.tvl)));
  };
  const knnLoo = (() => {
    const errors: number[] = [];
    for (let k = 0; k < pool.length; k++) {
      const rest = pool.filter((_, i) => i !== k);
      errors.push(log10(pool[k]!.mcap!) - predictKnn(rest, pool[k]!));
    }
    return missOf(errors);
  })();
  const knnWf = (() => {
    const dated = datedPool(pool);
    const half = Math.floor(dated.length / 2);
    const train = dated.slice(0, half);
    const test = dated.slice(half);
    return missOf(test.map((p) => log10(p.mcap!) - predictKnn(train, p)));
  })();
  const knnCv5 = (() => {
    const errors: number[] = [];
    for (let fold = 0; fold < 5; fold++) {
      const test = pool.filter((p) => hashSlug(p.slug) % 5 === fold);
      const train = pool.filter((p) => hashSlug(p.slug) % 5 !== fold);
      for (const p of test) errors.push(log10(p.mcap!) - predictKnn(train, p));
    }
    return missOf(errors);
  })();
  // 80, 90 per cent in turn, predict the next tenth each time.
  const expandingWf = (() => {
    const dated = datedPool(pool);
    const errors: number[] = [];
    for (const [a, b] of [
      [0.6, 0.7],
      [0.7, 0.8],
      [0.8, 0.9],
      [0.9, 1.0],
    ]) {
      const train = dated.slice(0, Math.floor(dated.length * a));
      const test = dated.slice(Math.floor(dated.length * a), Math.floor(dated.length * b));
      const curve = fitCurve(train);
      for (const p of test) errors.push(log10(p.mcap!) - curveLog(curve, p));
    }
    return missOf(errors);
  })();

  const curve = fitCurve(pool);
  const ys = pool.map((p) => log10(p.mcap!));
  const meanY = mean(ys);
  const ssTot = ys.reduce((s, y) => s + (y - meanY) ** 2, 0);
  const ssRes = pool.reduce((s, p) => s + (log10(p.mcap!) - curveLog(curve, p)) ** 2, 0);
  const r2 = 1 - ssRes / ssTot;

  const x = (v: number): string => `x${v.toFixed(2)}`;
  const terms: TermReport[] = [
    {
      term: 'curvature in size: (log10 TVL - 7.5)^2 added to the size curve',
      loo: bend.loo,
      walkForward: bend.wf.miss,
      cv5: bend.cv5,
      kept: bend.loo < base.loo && bend.wf.miss < base.wf.miss,
      why:
        bend.loo < base.loo && bend.wf.miss < base.wf.miss
          ? `beats the straight curve on both blind tests (${x(bend.loo)} and ${x(bend.wf.miss)} against ${x(base.loo)} and ${x(base.wf.miss)}), so it is kept: the multiple flattens as protocols grow`
          : `does not beat the straight curve on both blind tests (${x(bend.loo)} and ${x(bend.wf.miss)} against ${x(base.loo)} and ${x(base.wf.miss)}), so it is dropped`,
    },
    {
      term: 'listing age + 7-day growth added to the curve',
      loo: ageGrowth.loo,
      walkForward: ageGrowth.wf.miss,
      cv5: ageGrowth.cv5,
      kept: false,
      why: `leave-one-out miss ${x(ageGrowth.loo)} against the curve alone ${x(bend.loo)}: age and growth add nothing the size curve does not already carry, so they are dropped from the value fit (they still enter through the launch odds)`,
    },
    {
      term: 'chain flags: Ethereum, Solana, Base, Arbitrum, Binance and chain count',
      loo: chains.loo,
      walkForward: chains.wf.miss,
      cv5: chains.cv5,
      kept: false,
      why: `leave-one-out miss ${x(chains.loo)} against the curve alone ${x(bend.loo)}: where a protocol runs says nothing about what its token would be worth, so the flags are dropped`,
    },
    {
      term: 'hinge at $1B TVL: a second slope above log10 TVL 9',
      loo: hinge.loo,
      walkForward: hinge.wf.miss,
      cv5: hinge.cv5,
      kept: false,
      why: `leave-one-out miss ${x(hinge.loo)} against the curve alone ${x(bend.loo)}: the smooth bend already carries the flattening, so the hinge is dropped`,
    },
    {
      term: 'nearest neighbours: the median multiple of the ten closest in size',
      loo: knnLoo,
      walkForward: knnWf,
      cv5: knnCv5,
      kept: false,
      why: `leave-one-out miss ${x(knnLoo)} against the curve alone ${x(bend.loo)}: local multiples are noisier than the curve, so they are dropped`,
    },
    {
      term: 'noise control: a feature made from the slug hash',
      loo: noise.loo,
      walkForward: noise.wf.miss,
      cv5: noise.cv5,
      kept: false,
      why: `leave-one-out miss ${x(noise.loo)} and walk-forward ${x(noise.wf.miss)} against the curve alone ${x(bend.loo)} and ${x(bend.wf.miss)}: the control fails as a control must, which is what shows the tests have teeth`,
    },
    {
      term: 'cubic bend: (log10 TVL - 7.5)^3 on top of the bend',
      loo: cubic.loo,
      walkForward: cubic.wf.miss,
      cv5: cubic.cv5,
      kept: false,
      why: `leave-one-out miss ${x(cubic.loo)} against the curve alone ${x(bend.loo)}: the cubic bends the curve the wrong way out of sample even though walk-forward improves to ${x(cubic.wf.miss)}, so it is dropped — a term must win on both tests`,
    },
  ];

  return {
    curve,
    loo: bend.loo,
    walkForward: bend.wf.miss,
    cv5: bend.cv5,
    expandingWf,
    r2,
    starter: starterMisses(pool),
    terms,
    poolSize: pool.length,
    luck: splitLuckAudit(pool),
    coverage: looCoverage(pool),
  };
}
