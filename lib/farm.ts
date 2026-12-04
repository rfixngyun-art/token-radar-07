// radar-8: the farm plan. What a reader does, what it costs, what it earns.
//
// Every ranked protocol gets a ten-step plan with a day, an action, a gas
// cost, a time and a transaction count, and a verdict priced against the
// alternatives. The expected airdrop is the fitted launch value times the
// launch odds times a 5% farmer allocation, split over 3,000 assumed
// qualifying wallets. Gas is priced by the chain the plan runs on — a dollar
// on a cheap chain is not a dollar on Ethereum — time at $15 an hour, and the
// T-bill return on the deployed capital is shown beside the net so the reader
// can see what farming has to beat. Farm means the plan earns more per hour
// than the reader's time is worth; thin means it earns something but less;
// skip means it loses money. Every verdict is also tested at twice the gas,
// so the board can say which verdicts survive a gas spike.

import { daysListed, type Proto, type Snapshot } from './read.ts';

/** The farm economics, as the dashboard states them. */
export const FARM = {
  farmerAllocation: 0.05,
  assumedWallets: 3000,
  timeValueUsdPerHour: 15,
  tbillRate: 0.045,
  modelVersion: 'radar-8',
};

/** Stated gas for one transaction on a chain, in whole dollars or cents. */
export function gasOn(chain: string): number {
  const c = chain.toLowerCase();
  if (c === 'ethereum') return 8;
  if (c === 'bitcoin' || c === 'bittensor') return 2;
  if (c === 'solana') return 0.05;
  if (c === 'binance') return 0.15;
  if (
    c === 'arbitrum' ||
    c === 'base' ||
    c === 'optimism' ||
    c === 'polygon' ||
    c === 'blast' ||
    c === 'mode' ||
    c === 'zksync' ||
    c === 'scroll' ||
    c === 'linea' ||
    c === 'mantle'
  ) {
    return 0.2;
  }
  return 1;
}

/** The first chain a protocol names, or a neutral phrase. */
export function homeChain(p: Proto): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** The capital a farm position deploys, from the protocol's own TVL. */
export function capitalFor(p: Proto): number {
  if (p.tvl >= 5_000_000_000) return 250;
  if (p.tvl >= 1_000_000_000) return 150;
  if (p.tvl >= 100_000_000) return 100;
  return 50;
}

/** The hold in days, from the protocol's age: younger protocols need longer. */
export function holdFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** One farm step: its day, its action, what it spends, how long it takes, its transactions. */
export interface FarmStep {
  day: number;
  text: string;
  spendUsd: number;
  minutes: number;
  tx: number;
}

/** A category's two moves: the main position and a second qualifying touch. */
interface MovePair {
  match: RegExp;
  primary: (name: string, capital: number, chain: string) => string;
  secondary: (name: string, chain: string) => string;
}

const MOVES: MovePair[] = [
  {
    match: /lend|cdp|collateral/,
    primary: (n, c, ch) => `Lend $${c} of USDC into ${n} on ${ch} and keep the loan open.`,
    secondary: (n) => `Borrow $20 from ${n} against the deposit, then pay it back before the week ends so the wallet shows both sides.`,
  },
  {
    match: /dex|liquidity manager|leveraged farm/,
    primary: (n, c, ch) => `Put $${c} into ${n}'s deepest pool on ${ch} as liquidity and leave it there.`,
    secondary: (n, ch) => `Trade $10 through a ${n} pool on ${ch}, so the wallet shows a swap as well as liquidity.`,
  },
  {
    match: /yield aggregator|yield/,
    primary: (n, c, ch) => `Deposit $${c} of USDC in ${n}'s biggest vault on ${ch} and hold the vault shares.`,
    secondary: (n, ch) => `Shift $25 of vault shares into another ${n} vault on ${ch}.`,
  },
  {
    match: /bridge/,
    primary: (n, c, ch) => `Move $${c} of USDC through ${n} onto ${ch} and use the bridged funds inside its app.`,
    secondary: (n) => `Bridge $10 back the other way through ${n}, so the wallet shows volume in both directions.`,
  },
  {
    match: /staking|restak/,
    primary: (n, c) => `Stake $${c} of the chain asset with ${n} and hold the receipt token.`,
    secondary: (n) => `Claim the staking rewards once, then stake them again through ${n}.`,
  },
  {
    match: /perpetual|derivative|basis/,
    primary: (n, c) => `Post $${c} of USDC as margin on ${n} and open one small hedged trade.`,
    secondary: (n) => `Close the hedge on ${n}, then open a fresh one a week later, so the wallet shows repeated margin use.`,
  },
  {
    match: /prediction/,
    primary: (n, c) => `Stake $${c} on one outcome on ${n}.`,
    secondary: (n) => `Settle the first position, then back a second market on ${n}.`,
  },
  {
    match: /curator|allocator|risk/,
    primary: (n, c, ch) => `Put $${c} into a ${n} vault on ${ch} and hold the shares.`,
    secondary: (n, ch) => `Add $25 to a second ${n} vault on ${ch}, so the wallet holds two vaults.`,
  },
  {
    match: /stable/,
    primary: (n, c, ch) => `Hold $${c} of the stable asset through ${n} on ${ch}.`,
    secondary: (n) => `Redeem $10 of the stable asset and mint it again through ${n}.`,
  },
  {
    match: /rwa/,
    primary: (n, c, ch) => `Mint $${c} of ${n}'s yield-bearing asset on ${ch} and hold it.`,
    secondary: (n) => `Collect the yield the ${n} asset earned and leave the claim in the same wallet.`,
  },
  {
    match: /insurance/,
    primary: (n, c, ch) => `Buy $${c} of cover from ${n} on ${ch} and keep the policy active.`,
    secondary: (n) => `Extend the ${n} policy by a month before it runs out.`,
  },
  {
    match: /chain/,
    primary: (n, c) => `Send $${c} of USDC onto ${n}'s chain and use its main app once.`,
    secondary: (n) => `Stake or delegate $25 of the chain's asset through ${n}'s own staking.`,
  },
  {
    match: /index/,
    primary: (n, c, ch) => `Buy $${c} of ${n}'s index token on ${ch} and hold it.`,
    secondary: (n) => `Rebalance $25 of the index position through ${n}.`,
  },
  {
    match: /launchpad/,
    primary: (n, c, ch) => `Commit $${c} of USDC to ${n}'s next sale on ${ch}.`,
    secondary: (n) => `Claim the sale allocation on ${n} and hold it in the same wallet.`,
  },
  {
    match: /payment|card/,
    primary: (n, c) => `Top up $${c} through ${n} and spend from the balance once.`,
    secondary: (n) => `Spend a second time from the ${n} balance, on a different day.`,
  },
  {
    match: /farm/,
    primary: (n, c, ch) => `Stake $${c} of USDC in ${n}'s farm on ${ch} and leave it staked.`,
    secondary: (n) => `Harvest the farm rewards once and put them back into ${n}.`,
  },
  {
    match: /option/,
    primary: (n, c) => `Post $${c} of USDC as collateral on ${n} and open one small option trade.`,
    secondary: (n) => `Close the option and open another at a different strike on ${n}.`,
  },
];

/** The move pair for a protocol's category, or the generic pair. */
function movesFor(p: Proto): MovePair {
  const c = (p.category ?? '').toLowerCase();
  for (const m of MOVES) if (m.match.test(c)) return m;
  return {
    match: /$/,
    primary: (n, cap, ch) => `Deposit $${cap} of USDC in ${n} on ${ch} and leave the position open.`,
    secondary: (n) => `Do one more qualifying action on ${n}: a swap, a vote or a second deposit.`,
  };
}

/** A farm step as one string: day, action, gas, time, transactions. */
export function renderStep(step: FarmStep): string {
  let s = `Day ${step.day} \u00b7 ${step.text} Gas $${step.spendUsd} \u00b7 ${step.minutes} min \u00b7 ${step.tx} tx.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Keep the position open and check the protocol's own page.`;
  return s;
}

/** The ten-step farm plan for a protocol, from its own record alone. */
export function planFor(doc: Snapshot, p: Proto, gasMult = 1): FarmStep[] {
  const chain = homeChain(p);
  const capital = capitalFor(p);
  const age = daysListed(doc.asOf, p.listedAt);
  const hold = holdFor(age);
  const gas = Math.round(gasOn(chain) * gasMult * 100) / 100;
  const moves = movesFor(p);
  return [
    { day: 0, text: 'Start with a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', spendUsd: 0, minutes: 5, tx: 0 },
    { day: 0, text: moves.primary(p.name, capital, chain), spendUsd: gas, minutes: 15, tx: 1 },
    { day: 1, text: moves.secondary(p.name, chain), spendUsd: gas, minutes: 10, tx: 1 },
    { day: 7, text: `Do one more qualifying action — a deposit, a borrow, a swap or a vote — on ${p.name}.`, spendUsd: gas, minutes: 10, tx: 1 },
    { day: 14, text: `Do another qualifying action on ${p.name}, on a different day from the last one.`, spendUsd: gas, minutes: 10, tx: 1 },
    { day: 21, text: `Do a third qualifying action on ${p.name}, so the wallet shows steady use over three weeks.`, spendUsd: gas, minutes: 10, tx: 1 },
    { day: 28, text: `Claim whatever rewards ${p.name} shows for the position, and restake or hold them in the same wallet.`, spendUsd: gas, minutes: 10, tx: 1 },
    { day: hold, text: `On day ${hold}, check the position is still open and the wallet still holds the funds.`, spendUsd: 0, minutes: 5, tx: 0 },
    { day: hold, text: `Open ${p.name}'s own points or rewards page and claim only from the link it publishes; never pay to claim.`, spendUsd: 0, minutes: 10, tx: 0 },
    { day: hold, text: 'Log the wallet, the dates and every transaction in a farm journal, and write down how to unwind the position.', spendUsd: 0, minutes: 5, tx: 0 },
  ];
}

/** The costed verdict of a farm plan: expected airdrop, gas, time, T-bill, net. */
export interface FarmVerdict {
  capitalUsd: number;
  holdDays: number;
  gasUsd: number;
  timeMinutes: number;
  txCount: number;
  expectedAirdropUsd: number;
  timeCostUsd: number;
  tbillUsd: number;
  netUsd: number;
  netPerHourUsd: number;
  verdict: 'farm' | 'thin' | 'skip';
}

/** The capital tiers a farm plan is priced at, in whole dollars. */
export const CAPITAL_TIERS = [100, 250, 1000];

/** One tier's economics: the same plan, priced at that deposit. */
export interface FarmTier {
  capitalUsd: number;
  tbillUsd: number;
  netUsd: number;
  netPerHourUsd: number;
  verdict: 'farm' | 'thin' | 'skip';
  /** Whether the plan's net beats parking the same capital in T-bills. */
  beatsTbill: boolean;
}

/**
 * A tier's economics. The expected airdrop, the gas and the time do not
 * depend on the deposit — the airdrop is a fixed per-wallet share — so the
 * net and the net per hour are the same at every tier. What moves with the
 * deposit is the T-bill return: parking more capital earns more, so the bar
 * the plan has to beat rises with the tier. A tier "farms" on the
 * deposit-size question when its net beats the T-bill return on that same
 * capital.
 */
export function tierEconomics(
  fitted: number,
  odds: number,
  capital: number,
  hold: number,
  gasUsd: number,
  timeMinutes: number,
  txCount: number,
): FarmTier {
  const v = verdictFrom(fitted, odds, capital, hold, gasUsd, timeMinutes, txCount);
  return {
    capitalUsd: capital,
    tbillUsd: v.tbillUsd,
    netUsd: v.netUsd,
    netPerHourUsd: v.netPerHourUsd,
    verdict: v.verdict,
    beatsTbill: v.netUsd > v.tbillUsd,
  };
}

/** The smallest tier whose net beats the T-bill return, or null when none does. */
export function minViableCapital(tiers: FarmTier[]): number | null {
  for (const t of tiers) if (t.beatsTbill) return t.capitalUsd;
  return null;
}

/** The waterfall of one verdict: gross, less gas, less time, leaves net. */
export function waterfallText(v: FarmVerdict): string {
  return `Expected airdrop $${v.expectedAirdropUsd.toFixed(2)} − gas $${v.gasUsd.toFixed(2)} − time $${v.timeCostUsd.toFixed(2)} = net $${v.netUsd.toFixed(2)} ($${v.netPerHourUsd.toFixed(2)}/h). The same $${v.capitalUsd} parked in T-bills for ${v.holdDays} days at 4.5% earns $${v.tbillUsd.toFixed(2)} — the plan has to beat parking the capital, not just break even.`;
}

/** The verdict from a plan's totals, without rebuilding the plan. */
export function verdictFrom(
  fitted: number,
  odds: number,
  capital: number,
  hold: number,
  gasUsd: number,
  timeMinutes: number,
  txCount: number,
): FarmVerdict {
  const expectedAirdropUsd = (odds * fitted * FARM.farmerAllocation) / FARM.assumedWallets;
  const timeCostUsd = (timeMinutes / 60) * FARM.timeValueUsdPerHour;
  const tbillUsd = capital * FARM.tbillRate * (hold / 365);
  const netUsd = expectedAirdropUsd - gasUsd - timeCostUsd;
  const netPerHourUsd = netUsd / (timeMinutes / 60);
  const verdict: FarmVerdict['verdict'] = netUsd <= 0 ? 'skip' : netPerHourUsd >= FARM.timeValueUsdPerHour ? 'farm' : 'thin';
  return {
    capitalUsd: capital,
    holdDays: hold,
    gasUsd,
    timeMinutes,
    txCount,
    expectedAirdropUsd,
    timeCostUsd,
    tbillUsd,
    netUsd,
    netPerHourUsd,
    verdict,
  };
}

export function judgePlan(doc: Snapshot, p: Proto, fitted: number, odds: number, gasMult = 1): { plan: FarmStep[]; verdict: FarmVerdict } {
  const plan = planFor(doc, p, gasMult);
  const capital = capitalFor(p);
  const age = daysListed(doc.asOf, p.listedAt);
  const hold = holdFor(age);
  const gasUsd = plan.reduce((s, l) => s + l.spendUsd, 0);
  const timeMinutes = plan.reduce((s, l) => s + l.minutes, 0);
  const txCount = plan.reduce((s, l) => s + l.tx, 0);
  const verdict = verdictFrom(fitted, odds, capital, hold, gasUsd, timeMinutes, txCount);
  return { plan, verdict };
}
