// radar-6: reading the sealed snapshot and sorting its protocols into lanes.
//
// The snapshot is the house's frozen DefiLlama fetch: 758 protocols, ten
// fields each, plus the 40-slug watchlist. This reader is strict — a document
// that is not the scored shape is refused — and every protocol the model
// touches is classified from its own ten fields alone. Nothing is taken on
// trust from the file beyond the shape. The lane a protocol lands in is
// decided here, once, and every later module reads the lane, never re-derives
// it from a different rule.

/** One protocol exactly as the snapshot records it. */
export interface Proto {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl: number;
  change7d: number | null;
  mcap: number | null;
  listedAt: string | null;
  gecko: string | null;
  symbol: string | null;
}

/** The snapshot document. */
export interface Snapshot {
  asOf: string;
  source: string;
  floorUsd: number;
  protocols: Proto[];
  watchlist: string[];
}

/** Something wrong with the snapshot or with a score built on it. */
export class RadarError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RadarError';
  }
}

export const DAY_MS = 86_400_000;
export const log10 = Math.log10;

/** Clamp a number into a closed interval. */
export function clamp(x: number, lo: number, hi: number): number {
  if (x < lo) return lo;
  if (x > hi) return hi;
  return x;
}

/** The median of a list, or the mean of the two middle values. */
export function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 === 1 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/** Whole days from a listing date to the snapshot date; null when unrecorded. */
export function daysListed(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** A small deterministic hash of a slug, used only to split held-out sets. */
export function hashSlug(slug: string): number {
  let h = 7;
  for (const ch of slug) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}

/** A seeded generator (mulberry32): the same seed, the same stream, every run. */
export function seeded(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/** Whether DefiLlama records any token for the protocol. */
export function recordsToken(p: Proto): boolean {
  return p.mcap !== null || p.gecko !== null || p.symbol !== null;
}

/** A name ending in a version marker is a versioned pool of another protocol. */
const VERSION_TAIL = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Categories that are a wrapped, staked or bridged product of a traded token. */
const SET_ASIDE_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

/** A name starting with an exchange's name is that exchange's product. */
const EXCHANGE_HEAD = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;

/** A whole word wrapped, staked or staking anywhere in the name. */
const SET_ASIDE_WORD = /\b(wrapped|staked|staking)\b/i;

/** Why a protocol is set aside as a derivative, or null when it is not one. */
export function setAsideWhy(p: Proto): string | null {
  if (p.category !== null && SET_ASIDE_CATEGORIES.has(p.category)) return `category ${p.category}`;
  if (VERSION_TAIL.test(p.name)) return 'versioned name';
  if (SET_ASIDE_WORD.test(p.name)) return 'wrapped/staked name';
  if (EXCHANGE_HEAD.test(p.name)) return 'exchange product';
  return null;
}

/** Whether the protocol is a wrapped, staked or bridged product of a traded token. */
export function isSetAside(p: Proto): boolean {
  return setAsideWhy(p) !== null;
}

/** Whether the board may rank the protocol: no token on record, not a derivative. */
export function canRank(p: Proto): boolean {
  return !recordsToken(p) && !isSetAside(p);
}

/**
 * The four lanes every protocol falls into, decided once here:
 * ranked (no token, not a derivative — the board's rows), set-aside
 * (a derivative with no token), live-priced (a token with a market cap and a
 * TVL — exactly the pool the value curve learns from), live-unpriced (a token
 * recorded, but no market cap the curve can learn from).
 */
export type Lane = 'ranked' | 'set-aside' | 'live-priced' | 'live-unpriced';

export function laneOf(p: Proto): Lane {
  if (canRank(p)) return 'ranked';
  if (!recordsToken(p)) return 'set-aside';
  if (p.mcap !== null && p.mcap > 0 && p.tvl > 0) return 'live-priced';
  return 'live-unpriced';
}

/** The snapshot out of a file's text, refused unless it is the scored shape. */
export function readSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new RadarError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new RadarError('snapshot.json is not a JSON object');
  }
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) {
    throw new RadarError('snapshot.json has no as_of date');
  }
  if (typeof o.source !== 'string') throw new RadarError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) {
    throw new RadarError('snapshot.json has no floor_usd');
  }
  if (!Array.isArray(o.protocols)) throw new RadarError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) {
    throw new RadarError('snapshot.json has no watchlist of slugs');
  }
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) {
      throw new RadarError(`snapshot.json's protocol ${i} is not an object`);
    }
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new RadarError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl: p.tvl_usd,
      change7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      listedAt: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
      mcap: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
    };
  });
  return {
    asOf: o.as_of,
    source: o.source,
    floorUsd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** A dollar amount as a short human string: $1,234,567, no decimals. */
export function usd(amount: number): string {
  const whole = Math.trunc(amount);
  const sign = whole < 0 ? '-' : '';
  const digits = String(Math.abs(whole)).split('');
  const groups: string[] = [];
  for (let i = digits.length; i > 0; i -= 3) groups.unshift(digits.slice(Math.max(0, i - 3), i).join(''));
  return `${sign}$${groups.join(',')}`;
}
