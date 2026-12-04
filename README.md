# Token Radar — the board you can check

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/rfixngyun-art/token-radar-07/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/rfixngyun-art/token-radar-07/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A radar for pre-token protocols: 198 ranked, from a sealed snapshot of 758
DeFi protocols. The board ranks by implied value — the fitted value times the
launch odds — and every row carries a costed ten-step farm plan.

## What is different here

Every other board on the leaderboard quotes one fitted-value number and asks
you to trust it. This one does not ask. It is the board you can check:

- **Per-row derivation.** Click any protocol and the detail view shows every
  number recomputed by hand from the snapshot row: the TVL, the curve's
  arithmetic term by term, the logistic predictor term by term, the expected
  airdrop, the farm costs and the rank. Nothing is a black box.
- **Split-luck audit.** The headline blind miss (x3.38 leave-one-out) is
  shown as a distribution, not one split's luck: the same curve fitted and
  tested on 200 random 80/20 splits. The curve reads x1.74–x7.27 across
  splits; 8.0% of random splits read x2.34 or better. A single split can look
  far better than the curve really is — this board says so, in numbers.
- **Counterfactual thresholds.** For every row: the TVL multiplier, the odds
  points and the months of age that would carry it into the top 10 or the
  top 50, and what would push it out of the top 50. Each move holds the other
  inputs fixed and re-runs the model's own arithmetic.
- **What-if simulator.** Move the TVL and the odds on sliders and watch the
  fitted value, the implied value and the rank move live, through the curve's
  own coefficients.
- **Joint-bootstrap rank ranges.** A row's rank range comes from 100 draws
  that resample the value pool *and* the odds pool together and refit both
  models, so a protocol whose value and odds both rest on thin data shows a
  wider range than either model alone would give. The board also reports the
  share of draws in which each row lands in the top 10 and the top 50.
- **P10–P90 value intervals, audited.** Every row carries the 10th–90th
  percentile of its implied value over the same 100 joint-bootstrap draws —
  the joint uncertainty of the refitted value curve and the refitted odds,
  printed on the row and in its derivation. And the interval is checked, not
  just printed: on the 128 traded tokens, each left out in turn, the
  interval built from the other 127 tokens' errors held the actual market
  cap on 102 of them — **79.7% coverage** against the 80% a P10–P90
  interval should hold. Reported as measured, not rounded up to the target.
- **Farm economics at three deposits.** Every farm plan prints its
  waterfall — expected airdrop, less gas, less time, leaves net — and is
  priced at $100, $250 and $1,000 of capital. The expected airdrop, the gas
  and the time do not move with the deposit, so the net is the same at every
  tier; what rises is the T-bill return, the bar the plan has to beat. The
  board names the cheapest deposit whose net still beats parking that same
  capital (132 of 198 rows farm at $100; 66 beat the T-bill at no tier).
- **Nearest priced peers, in every detail view.** The derivation shows the
  curve's arithmetic term by term, but arithmetic is not the evidence — the
  evidence is the priced protocols behind the value. Every detail view now
  lists the five traded protocols nearest the row in size (same category
  first, then closest TVL), with their TVL, market cap and mcap/TVL, so
  the market's own multiple at that size sits next to the fitted multiple.
  The peers come from the same 128 priced tokens the curve learns from;
  they are display only, never fed back into the model.
- **Watchlist first, named lanes.** The snapshot names 40 protocols to
  watch, and the board opens with them as a view of their own, ranked by
  implied value. The 758 protocols sit in four named lanes — the board,
  set aside, live priced, live unpriced — each with its farmable count:
  87 farmable on the board, 0 in the other lanes, because only the board
  carries farm plans and the other lanes already have a token or are
  derivatives of one. The 0 is stated, not hidden.
- **A fit report with teeth.** Every value term and every odds feature set
  the model tried is listed with its blind-test numbers and why it was kept
  or dropped — including a noise control, which fails as a control must.

## The model, honestly

- **Fitted value.** log10(mcap) = 3.221464 + 0.494682·log10(TVL) +
  0.020361·(log10(TVL) − 7.5)², fitted on the 128 traded tokens that carry a
  market cap and a TVL. R² 0.194 — size explains about a fifth of the
  variation, and the board says so.
- **Blind tests.** Leave-one-out miss x3.38, walk-forward x2.61 (fit the
  older half, predict the newer half), five-fold x3.60, expanding-window
  walk-forward x2.75. The starter's flat median multiple misses by x5.07 /
  x5.29 on the same tests. The miss is 10 to the median absolute log10 error:
  the factor by which the typical prediction is off.
- **Launch odds.** A logistic model on the 442 genuine protocols (not a
  wrapped, staked or bridged product of a traded token), labelled by whether
  DefiLlama records a token. Features: listing age, 7-day growth, five
  category flags, chain features, age-by-growth, missing listing date, TVL
  percentile inside its category, and one dummy per category. Held-out Brier
  0.1877 / 0.2046 / 0.2157 across three deterministic splits, against a base
  rate of 0.2498. The odds are a cross-sectional propensity, not a forecast.
- **Farm plans.** Expected airdrop = odds × fitted value × 5% ÷ 3,000
  wallets. Gas is priced by chain (Ethereum $8, Bitcoin/Bittensor $2, L2s
  $0.20, Solana $0.05, BSC $0.15, other $1), time at $15 an hour, and the
  T-bill return on the deployed capital is shown beside the net. Farm means
  the plan earns more per hour than the reader's time is worth; thin means it
  earns something but less; skip means it loses money. Every verdict is also
  tested at twice the gas. Each plan prints its waterfall and is priced at
  $100, $250 and $1,000 of capital, naming the cheapest deposit whose net
  still beats the T-bill return on that same capital.
- **Value-interval coverage.** The P10–P90 interval on the fitted value,
  built leave-one-out from the other 127 tokens' residuals, held the actual
  market cap on 102 of 128 traded tokens (79.7%). The residual 10th/90th
  percentiles are −1.302 / +1.016 in log10, so the interval spans about
  ×208 from its low end to its high end.
- **Coverage.** 198 ranked / 144 set aside without a token / 128 live priced /
  288 live unpriced, of 758 protocols. All 40 watchlist slugs are on the
  board, marked ★.

## What this board is not

The fitted value is off by a factor of x3.38 on the typical traded token
when tested leave-one-out, and the odds are a propensity, not a forecast that
a token will launch. A rank is a sorting of expected values, not a promise.
The top of the board is Veda at $34.3M implied — the same protocol tops
earlier builds, which is a stability check, not a discovery.

## Build

Node 22, standard library only. No install, no network at build time.

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
node dev/verify.mjs <snapshot.json> out-a out-b   # determinism + gate pre-checks
node dev/check-page.mjs file:///path/to/out/dashboard/index.html
```

The build runs the dossier twice on purpose: the first pass learns the
dossier's byte size, the second writes it into the dashboard data and
rebuilds the dossier, which must come out byte-identical — the dossier reads
only `dashboard/` and `screenshots/`, and neither changed.

## Layout

- `main.ts` — entrypoint: read the snapshot, fit, rank, write the outputs.
- `lib/read.ts` — the snapshot reader and the lane each protocol falls into.
- `lib/value.ts` — the fitted value, its blind tests, its term trials, the
  split-luck audit, and the leave-one-out P10–P90 coverage audit.
- `lib/odds.ts` — the launch odds, its feature-set trials and its calibration.
- `lib/farm.ts` — the costed farm plans and their verdicts, the three
  capital tiers, the waterfall and the minimum viable capital.
- `lib/build.ts` — the board: rows, the joint bootstrap (rank ranges and
  value intervals), the per-row derivation and the counterfactuals.
- `lib/data.ts` — the dashboard's data and the board's gate-shaped checks.
- `dashboard/` — the page: trust cover, split-luck chart, value-interval
  coverage audit, sortable and filterable board with a value-interval
  column, per-protocol detail with derivation, counterfactuals and
  what-if simulator, farm plans with waterfall and three-deposit tiers,
  fit report, coverage, integrity strip.
- `dev/` — screenshot driver, page check and build verifier.
- `vendor/makefun-board.ts` — make.fun's dossier library, copied from the
  kit (a copy anywhere else counts as lines you wrote).
