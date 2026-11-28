// The token radar's model: one sealed snapshot of the protocol universe in, one ranked board out.
//
// The board ranks protocols that record no token yet by an implied launch value. The value is not
// a flat guess and it is not a list of names: every figure in it is derived from the snapshot
// itself, in three factors a reader can check on the dashboard's own Live view.
//
//   implied_value_usd = tvl_usd x peer_multiple(category) x growth_factor x maturity_factor
//
//   peer_multiple(category)  The market's own yardstick. Protocols in the same DefiLlama category
//                            whose token already trades give ratios mcap_usd / tvl_usd; the
//                            category's multiple is their median, combined with the global
//                            median in log space with SHRINK_PEERS pseudo-peers, then clamped to
//                            [MULTIPLE_MIN, MULTIPLE_MAX]. Log space is the honest way to
//                            average ratios: a category with many peers keeps its own median,
//                            while one wild peer (a prediction market at 400x its TVL) cannot
//                            pin a thin category to the clamp. A category with no trading
//                            peers uses the global median itself.
//   growth_factor            1 + GROWTH_WEIGHT x clamp(change_7d, GROWTH_FLOOR, GROWTH_CAP) / 100.
//                            A protocol whose 7-day change DefiLlama does not report scores 1:
//                            unreported momentum is neutral, never invented.
//   maturity_factor          MATURITY_BASE + MATURITY_SPAN x min(age_days, MATURITY_DAYS) /
//                            MATURITY_DAYS, where age runs from listed_at to the snapshot's
//                            as_of. A protocol that has carried real TVL for years with no token
//                            recorded is a stronger launch candidate than a week-old pool; an
//                            unknown listing date scores the neutral AGE_UNKNOWN_FACTOR.
//
// The board covers every slug on the snapshot's watchlist (the floor, never the ceiling) and adds
// every other rankable pre-token protocol the watchlist leaves out, above the floor as well as
// below it: the early rows the radar exists to find. Rankable keeps the watchlist's own
// discipline at every size: the protocol records no
// token, and it is not a wrapped, staked or bridged product of one that trades, not a versioned
// pool of another protocol, not an exchange's own listing. Protocols whose token already trades
// are never ranked; they are carried apart as the Live set, with the market's own values.
//
// A protocol on the board "records no token" in DefiLlama's record as of the snapshot. That is
// all the snapshot can say, and it is all this model claims.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, stated on the dashboard so a reader can recompute any row. */
export interface ModelConstants {
  shrink_peers: number;
  multiple_min: number;
  multiple_max: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_base: number;
  maturity_span: number;
  maturity_days: number;
  unknown_age_factor: number;
}

export const MODEL: ModelConstants = {
  shrink_peers: 6,
  multiple_min: 0.02,
  multiple_max: 2.5,
  growth_weight: 0.35,
  growth_floor: -50,
  growth_cap: 100,
  maturity_base: 0.7,
  maturity_span: 0.3,
  maturity_days: 1460,
  unknown_age_factor: 0.85,
};

/** The model's version label: the dashboard names it and board.json carries it. */
export const MODEL_VERSION = 'peer-multiple-1';

/** How many rankable pre-token protocols beyond the watchlist the early radar carries, by TVL. */
export const EARLY_ROWS = 200;

/** How many already-trading protocols the dashboard's Live view carries, by market cap. */
export const LIVE_ROWS = 24;

/** One row of board.json: the ranked board's row, with the model's own inputs kept beside the claim. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  model: {
    peer_multiple: number;
    peer_count: number;
    growth_factor: number;
    maturity_factor: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** A category's peer evidence: how many trading peers, their raw median, and the multiple used. */
export interface CategoryMultiple {
  category: string;
  peer_count: number;
  median_ratio: number;
  multiple: number;
}

/** The dashboard's view of one board row: the row itself, farm plan included. */
export interface RadarRow extends BoardRow {}

/** An already-trading protocol: the market's own value, never a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  mcap_tvl: number | null;
}

/** Everything the dashboard renders: the board, the Live set, the peer table and the model. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  global_multiple: number;
  global_peers: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  categories: CategoryMultiple[];
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

/** The median of a non-empty list of numbers. */
function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/** Whole days from listed_at to the snapshot's as_of, clamped at zero; null when either is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether a protocol records no token in the snapshot: no CoinGecko id and no symbol. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.gecko_id === null && p.symbol === null;
}

/** Categories that are a wrapped, staked or bridged product of a token that already trades, or an exchange itself. */
const PRODUCT_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** A whole word wrapped, staked or staking in a name marks a product of another protocol's token. */
const PRODUCT_WORD = /\b(wrapped|staked|staking)\b/i;

/** Names that begin with an exchange's name are that exchange's own product, not a launch candidate. */
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/**
 * Whether the board may rank a protocol: it records no token, and it is not a wrapped, staked or
 * bridged product of one that trades, not a versioned pool, and not an exchange's own product.
 * The same discipline the house's watchlist applies at the floor, applied at every size.
 */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name)) return false;
  if (PRODUCT_WORD.test(p.name)) return false;
  for (const prefix of EXCHANGE_PREFIXES) {
    if (p.name === prefix || p.name.startsWith(`${prefix} `)) return false;
  }
  return true;
}

/** The peer evidence of one category: its trading peers' ratios, their median and the shrunk multiple. */
export interface PeerTable {
  globalMedian: number;
  globalPeers: number;
  byCategory: Map<string, CategoryMultiple>;
}

/**
 * The market's own yardsticks, from the snapshot alone: every protocol whose token already
 * trades and whose market cap is recorded and positive gives a ratio mcap_usd / tvl_usd.
 * A category's multiple is its ratios' median combined with the global median in log space
 * (a weighted geometric mean, SHRINK_PEERS pseudo-peers on the global side) and clamped:
 * well-populated categories keep their own median almost untouched, thin ones bend toward
 * the market as a whole, and no single wild ratio can dominate either way.
 */
export function peerMultiples(snapshot: Snapshot, model: ModelConstants = MODEL): PeerTable {
  const ratiosByCategory = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (isPreToken(p)) continue;
    if (p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    all.push(ratio);
    const key = p.category ?? '';
    const list = ratiosByCategory.get(key);
    if (list === undefined) ratiosByCategory.set(key, [ratio]);
    else list.push(ratio);
  }
  const globalMedian = all.length > 0 ? median(all) : 0;
  const byCategory = new Map<string, CategoryMultiple>();
  for (const [key, ratios] of ratiosByCategory) {
    const med = median(ratios);
    const shrunk =
      med > 0 && globalMedian > 0
        ? Math.exp((ratios.length * Math.log(med) + model.shrink_peers * Math.log(globalMedian)) / (ratios.length + model.shrink_peers))
        : med;
    byCategory.set(key, {
      category: key === '' ? 'Uncategorized' : key,
      peer_count: ratios.length,
      median_ratio: round4(med),
      multiple: round4(clamp(shrunk, model.multiple_min, model.multiple_max)),
    });
  }
  return { globalMedian, globalPeers: all.length, byCategory };
}

/** The three factors and the implied value one protocol gets under `model` and the peer table. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  peers: PeerTable,
  model: ModelConstants = MODEL,
): { implied: number; multiple: number; peerCount: number; growthFactor: number; maturityFactor: number; age: number | null } {
  const entry = peers.byCategory.get(protocol.category ?? '');
  const multiple = entry === undefined ? round4(clamp(peers.globalMedian, model.multiple_min, model.multiple_max)) : entry.multiple;
  const peerCount = entry === undefined ? peers.globalPeers : entry.peer_count;
  const growthPct = protocol.change_7d === null ? 0 : clamp(protocol.change_7d, model.growth_floor, model.growth_cap);
  // The factors are rounded to the board's own precision before they multiply, so the value a
  // reader recomputes from the printed factors is the value the board carries, to the dollar.
  const growthFactor = round4(protocol.change_7d === null ? 1 : 1 + (growthPct / 100) * model.growth_weight);
  const age = ageDays(asOf, protocol.listed_at);
  const maturityFactor = round4(
    age === null
      ? model.unknown_age_factor
      : model.maturity_base + (Math.min(age, model.maturity_days) / model.maturity_days) * model.maturity_span,
  );
  const implied = Math.max(1, Math.round(protocol.tvl_usd * multiple * growthFactor * maturityFactor));
  return { implied, multiple, peerCount, growthFactor, maturityFactor, age };
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** Gas for one transaction on the protocol's main chain: mainnet is dear, the rest are not. */
function gasFor(p: SnapshotProtocol): { one: string; week: string } {
  const main = (p.chains[0] ?? '').toLowerCase();
  if (main === 'ethereum') return { one: 'about $10 of mainnet gas', week: 'about $6 of mainnet gas a week' };
  return { one: 'about $2 of gas', week: 'about $2 of gas a week' };
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 500;
  if (p.tvl_usd >= 1_000_000_000) return 250;
  if (p.tvl_usd >= 100_000_000) return 100;
  if (p.tvl_usd >= 10_000_000) return 50;
  return 25;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category family's core action and follow-up, in words a farmer can follow. */
function actionsFor(p: SnapshotProtocol, capital: number, chain: string): { core: string; follow: string } {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) {
    return {
      core: `Supply $${capital} of USDC as collateral to ${name} on ${chain} and leave the position open.`,
      follow: `Borrow about 30 percent of the supplied value once and re-supply half of it, so both sides of ${name}'s market carry your activity.`,
    };
  }
  if (c.includes('dex') || c.includes('aggregator') || c.includes('liquidity')) {
    return {
      core: `Swap $${capital} through ${name} on ${chain}, then provide the proceeds as liquidity in its main stable pair.`,
      follow: `Split the liquidity across two fee tiers or pools of ${name} so the position earns fees in more than one market.`,
    };
  }
  if (c.includes('derivative') || c.includes('perpetual') || c.includes('options') || c.includes('interest rate')) {
    return {
      core: `Deposit $${capital} of USDC as margin on ${name} and open one small hedged trade you can hold.`,
      follow: `Roll the hedge once a week instead of closing it, keeping margin usage and trade count active on ${name}.`,
    };
  }
  if (c.includes('rwa') || c.includes('basis') || c.includes('stable') || c.includes('restak') || c.includes('staking pool')) {
    return {
      core: `Mint or deposit $${capital} of the yield asset through ${name} on ${chain} and hold the receipt token in the same wallet.`,
      follow: `Add a second, smaller deposit on a different week so ${name} records recurring rather than one-off use.`,
    };
  }
  if (c.includes('curator') || c.includes('allocator') || c.includes('indexes') || c.includes('yield')) {
    return {
      core: `Deposit $${capital} into a ${name} vault on ${chain} and keep the vault shares in the farming wallet.`,
      follow: `Move a quarter of the shares to a second ${name} vault after two weeks, so two strategies carry your balance.`,
    };
  }
  if (c.includes('prediction')) {
    return {
      core: `Fund $${capital} on ${name} and take one position in its most liquid market.`,
      follow: `Settle or roll the position when the market closes and take the next one, keeping a continuous record on ${name}.`,
    };
  }
  if (c.includes('insurance')) {
    return {
      core: `Buy $${capital} of cover from ${name} on ${chain} for a position you actually hold and keep the policy to expiry.`,
      follow: `Renew the cover once before it lapses so ${name} records a returning policyholder, not a single purchase.`,
    };
  }
  if (c.includes('chain')) {
    return {
      core: `Bridge $${capital} of USDC to ${name}'s chain and make your first transactions there from the farming wallet.`,
      follow: `Use two native apps on the chain each week so the wallet reads as a real user of ${name}, not a bridge tourist.`,
    };
  }
  if (c.includes('payment') || c.includes('card')) {
    return {
      core: `Fund $${capital} on ${name} and route one real payment or card purchase a week through it.`,
      follow: `Keep a small standing balance on ${name} between payments so the account stays active across snapshots.`,
    };
  }
  return {
    core: `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open in the farming wallet.`,
    follow: `Repeat the core action once on a second week with a quarter of the amount, so ${name} records recurring use.`,
  };
}

/** A farm step held to the gate's shape: one string, 20 to 600 characters once trimmed. */
function step(text: string, cost: string, time: string): string {
  let s = `${text} Cost: ${cost}. Time: ${time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and re-check the protocol's own page each week.`;
  return s;
}

/**
 * A protocol's farm plan: six steps, each an action with what it costs and how long it takes.
 * The plan is derived from the protocol's own record (category, chains, TVL, age) by
 * actionsFor and the tier helpers, never from a hand-written list of protocol names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): string[] {
  const chain = chainOf(p);
  const gas = gasFor(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const { core, follow } = actionsFor(p, capital, chain);
  const secondChain = p.chains.length > 1 ? p.chains[1]! : null;
  return [
    step(
      `Open a fresh wallet for ${p.name} alone, write its seed phrase on paper, and fund it from an exchange.`,
      'under $3 to fund, and never reuse this wallet for unrelated funds',
      '10 minutes',
    ),
    step(core, `$${capital} of capital and ${gas.one}`, '15 minutes to set up'),
    step(follow, `about $${Math.max(10, Math.round(capital / 5))} more of capital and ${gas.one}`, '10 minutes'),
    step(
      secondChain === null
        ? `Make one qualifying action on ${p.name} every week: a deposit, a swap, a renewal or a claim check.`
        : `Make one qualifying action every week, alternating between ${chain} and ${secondChain} where ${p.name} runs on both.`,
      gas.week,
      '10 minutes a week',
    ),
    step(
      `Hold the position for at least ${hold} days so the activity spans several weekly snapshots of ${p.name}.`,
      `the $${capital} stays in the position for the whole window`,
      `${hold} days`,
    ),
    step(
      `Claim only from the points or rewards page ${p.name} itself publishes, keep a farm log of wallet, dates and transactions, and unwind by reversing the core action.`,
      'nothing to check the page, and never pay anyone to claim',
      '10 minutes',
    ),
  ];
}

/** The already-trading protocols, by market cap, for the dashboard's Live view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      mcap_tvl: p.mcap_usd !== null && p.tvl_usd > 0 ? round4(p.mcap_usd / p.tvl_usd) : null,
    }));
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const peers = peerMultiples(snapshot, model);
  const watch = new Set(snapshot.watchlist);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug on it is ranked, whatever the filters below would say.
  for (const slug of snapshot.watchlist) {
    const p = snapshot.protocols.find((q) => q.slug === slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: every other rankable pre-token protocol, by TVL, capped. The watchlist is a
  // floor, not a ceiling, in both directions: a rankable protocol above the floor that the list
  // leaves out (DefiLlama records a parent for it) is as much a subject as one below it.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => {
    const v = impliedValue(p, snapshot.as_of, peers, model);
    return { p, ...v };
  });
  scored.sort((a, b) => b.implied - a.implied || b.p.tvl_usd - a.p.tvl_usd || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    watchlist: watch.has(s.p.slug),
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      peer_multiple: s.multiple,
      peer_count: s.peerCount,
      growth_factor: round4(s.growthFactor),
      maturity_factor: round4(s.maturityFactor),
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age),
  }));
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const peers = peerMultiples(snapshot, model);
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const categories = [...peers.byCategory.values()].sort((a, b) => b.peer_count - a.peer_count || (a.category < b.category ? -1 : 1));
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    global_multiple: round4(clamp(peers.globalMedian, model.multiple_min, model.multiple_max)),
    global_peers: peers.globalPeers,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: board.filter((r) => !r.watchlist).length,
    live_size: live.length,
    categories,
    rows: board,
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared value, farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  if (board.length < 100) return `the board holds ${board.length} rows, under the gate's 100`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug} has a farm step of ${t.length} characters`;
    }
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
