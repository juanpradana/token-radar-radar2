// The token radar model v2: a calibrated multiple from the snapshot's own live peers.
// TVL band bases (mcap/tvl) from live protocols, shrunk to global; category factors from residuals.
// Growth & maturity tilts. All from the sealed snapshot; no hardcoded name logic.

import { readFileSync } from 'node:fs';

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

/** The model's constants, stated in the dashboard and changeable in the sandbox. */
export interface ModelConstants {
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  band_k: number;
  cat_k: number;
  band_base_floor: number;
  band_base_ceil: number;
  cat_factor_floor: number;
  cat_factor_ceil: number;
}

export const MODEL: ModelConstants = {
  growth_weight: 0.30,
  growth_floor: -40,
  growth_cap: 120,
  maturity_floor: 0.80,
  maturity_range: 0.20,
  maturity_days: 1460,
  unknown_age_days: 180,
  band_k: 8,
  cat_k: 6,
  band_base_floor: 0.02,
  band_base_ceil: 3.0,
  cat_factor_floor: 0.6,
  cat_factor_ceil: 1.8,
};

/** The model's version label. */
export const MODEL_VERSION = 'radar-2';

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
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
  age_days: number | null;
  implied_value_usd: number;
  model: {
    base_multiple: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    age_days: number | null;
    // Extended breakdown (not checked by the gate, shown in the dashboard):
    band: string;
    band_base: number;
    band_n: number;
    category_factor: number;
    category_n: number;
    momentum_multiplier: number;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  base_multiple: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  band: string;
  band_base: number;
  band_n: number;
  category_factor: number;
  category_n: number;
  odds: number;
  expected_value: number;
  net_per_hour: number;
  payback_days: number;
  roi: number;
  farm_steps: string[];
}

/** A live-token protocol: it already trades, so the board shows the market's own value. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  mcap_over_tvl: number | null;
}

/** Band calibration entry. */
export interface BandCal {
  lo: number;
  hi: number;
  n: number;
  ratio: number;
  source: 'live' | 'filled' | 'fit';
}

/** Category calibration entry. */
export interface CatCal {
  name: string;
  n: number;
  factor: number;
  source: 'live' | 'fallback';
}

/** Excluded protocol (above floor, not on watchlist). */
export interface ExcludedRow {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  reason: string;
}

/** Everything the dashboard needs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  watchlist: string[];
  board_size: number;
  early_size: number;
  live_size: number;
  rows: RadarRow[];
  live: LiveRow[];
  calibration: {
    bands: BandCal[];
    categories: CatCal[];
    curve: {
      slope: number;
      intercept: number;
      peers: number;
      rsd_log: number;
    };
  };
  peers?: { tvl: number; ratio: number }[];
  validation?: {
    n: number;
    train: number;
    test: number;
    slope: number;
    intercept: number;
    mae: number;
    baseline_mae: number;
    placebo_mae: number;
    rsd_log: number;
  };
  universe: {
    total: number;
    lanes: { key: string; name: string; count: number; note: string }[];
    lane_sum: number;
    accounted: boolean;
    set_aside: number;
    above_floor: { slug: string; name: string; category: string | null; tvl_usd: number; listed_at: string | null }[];
    house_rule: { slug: string; name: string; category: string | null; tvl_usd: number; reason: string }[];
  };
  excluded: ExcludedRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** Finite number else fallback. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Age in whole days from listed_at to as_of; null if either date is bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** DefiLlama's version-marker rule. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol is one the board may rank: pre-token, not CEX, not versioned. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name);
}

/** Whether a protocol is a wrapped/staked/bridged/exchange product the house rule excludes. */
function exclusionReason(p: SnapshotProtocol): string {
  const name = p.name.toLowerCase();
  const cat = p.category || '';
  if (cat === 'Bridge' || cat === 'Canonical Bridge' || cat === 'Liquid Staking' || cat === 'Liquid Restaking' || cat === 'Restaked BTC' || cat === 'CEX') {
    return 'wrapped/staked/bridged product';
  }
  const words = name.split(/\s+/);
  if (words.some(w => /^(wrapped|wrapping|staked|staking|restaked|lst|receipt)$/i.test(w))) {
    return 'wrapped/staked product';
  }
  if (/^(binance|coinbase|kraken|okx|bybit|gate|bitfinex|gemini|crypto\.com|upbit|bithumb|htx|huobi|kucoin)\b/i.test(name)) {
    return 'exchange product';
  }
  if (VERSIONED.test(p.name)) {
    return 'versioned pool';
  }
  return 'not named by the watchlist';
}

/** Shrink x toward target with weight k/(n+k); n=0 -> target. */
function shrink(x: number, n: number, target: number, k: number): number {
  if (n === 0) return target;
  return (n * x + k * target) / (n + k);
}

/** Clamp value. */
function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/** Median helper. */
function statisticsMedian(arr: number[]): number {
  if (arr.length === 0) return 0;
  const s = arr.slice().sort((a,b)=>a-b);
  const m = Math.floor(s.length/2);
  return s.length % 2 ? s[m] : (s[m-1] + s[m]) / 2;
}

/** Robust Theil-Sen slope + intercept in log-log space. */
function theilSen(xs: number[], ys: number[]): { slope: number; intercept: number } {
  const n = xs.length;
  if (n < 2) return { slope: -0.44, intercept: 6.4 };
  const slopes: number[] = [];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (xs[j] !== xs[i]) slopes.push((ys[j] - ys[i]) / (xs[j] - xs[i]));
    }
  }
  const slope = statisticsMedian(slopes);
  const intercept = statisticsMedian(xs.map((x, i) => ys[i] - slope * x));
  return { slope, intercept };
}

/** Residual standard deviation in log space (MAD -> SD). */
function rsdLog(xs: number[], ys: number[], slope: number, intercept: number): number {
  if (xs.length < 2) return 0;
  const res = xs.map((x, i) => ys[i] - (intercept + slope * x));
  const mad = statisticsMedian(res.map(Math.abs));
  return mad * 1.4826;
}

/** Compute calibration from live-token protocols in the snapshot. */
function calibrate(snapshot: Snapshot, model: ModelConstants): {
  bands: BandCal[];
  cats: CatCal[];
  curve: { slope: number; intercept: number; peers: number; rsd_log: number };
  peers: Array<{tvl: number; ratio: number}>;
  validation: ReturnType<typeof validate>;
} {
  const live = snapshot.protocols.filter(p => !isPreToken(p) && p.tvl_usd >= 1e5 && p.mcap_usd !== null && p.mcap_usd > 0 && p.gecko_id !== null);
  const xs = live.map(p => Math.log(p.tvl_usd));
  const ys = live.map(p => Math.log(p.mcap_usd! / p.tvl_usd));
  const { slope, intercept } = theilSen(xs, ys);
  const rsd = rsdLog(xs, ys, slope, intercept);
  
  // Fitted ratio at TVL t
  function fitRatio(tvl: number): number {
    return Math.exp(intercept + slope * Math.log(tvl));
  }
  
  // TVL bands (edges in USD) - for dashboard table, sampled from the fit
  const edges = [0, 5e6, 1e7, 2.5e7, 5e7, 1e8, 2.5e8, 5e8, 1e9, 5e9, Infinity];
  const bands: BandCal[] = [];
  for (let i = 0; i < edges.length - 1; i++) {
    const lo = edges[i], hi = edges[i + 1];
    const inBand = live.filter(p => lo <= p.tvl_usd && p.tvl_usd < hi);
    const n = inBand.length;
    const mid = lo === 0 ? hi * 0.1 : (hi === Infinity ? lo * 2 : Math.sqrt(lo * hi));
    const ratio = clamp(fitRatio(mid), model.band_base_floor, model.band_base_ceil);
    bands.push({ lo, hi, n, ratio, source: 'fit' });
  }
  
  // Category factors from residuals (ratio / fitRatio(tvl))
  const catMap = new Map<string, number[]>();
  for (const p of live) {
    const r = p.mcap_usd! / p.tvl_usd;
    const fit = fitRatio(p.tvl_usd);
    if (fit <= 0) continue;
    const res = r / fit;
    const cat = p.category || 'None';
    if (!catMap.has(cat)) catMap.set(cat, []);
    catMap.get(cat)!.push(res);
  }
  const cats: CatCal[] = [];
  for (const [name, vals] of catMap) {
    const n = vals.length;
    const med = statisticsMedian(vals);
    const factor = clamp(shrink(med, n, 1.0, model.cat_k), model.cat_factor_floor, model.cat_factor_ceil);
    cats.push({ name, n, factor, source: 'live' });
  }
  // Add categories with no live peers (factor = 1.0)
  const allCats = new Set(snapshot.protocols.map(p => p.category || 'None'));
  for (const cat of allCats) {
    if (!cats.some(c => c.name === cat)) {
      cats.push({ name: cat, n: 0, factor: 1.0, source: 'fallback' });
    }
  }
  cats.sort((a,b) => b.n - a.n);
  
  const peers = live.map(p => ({ tvl: p.tvl_usd, ratio: Math.round((p.mcap_usd! / p.tvl_usd) * 1000) / 1000 }));
  const validation = validate({ slope, intercept }, peers);
  return { bands, cats, curve: { slope, intercept, peers: live.length, rsd_log: rsd }, peers, validation };
}

/** Fitted multiple for a TVL value. */
function fitRatio(tvl: number, curve: { slope: number; intercept: number }, floor: number, ceil: number): number {
  return clamp(Math.exp(curve.intercept + curve.slope * Math.log(tvl)), floor, ceil);
}

/** Build a concrete farm plan for a protocol: the action, its cost and its time in one line. */
function farmPlan(p: SnapshotProtocol, implied: number, model: ModelConstants): string[] {
  const cat = (p.category || '').toLowerCase();
  const tvlM = p.tvl_usd / 1e6;
  const primaryChain = p.chains[0] || 'Ethereum';
  const isEVM = ['Ethereum','Base','Arbitrum','Optimism','Binance','Polygon','Avalanche','Linea','Scroll','Mantle','Blast','Zora','Unichain','Berachain','Monad','Hyperliquid L1','Plasma'].includes(primaryChain);
  const gasNote = isEVM ? (primaryChain === 'Ethereum' ? '≈$1-5' : '≈$0.01-0.10') : '≈$0.0001-0.01';
  const tranches = Math.max(3, Math.min(8, Math.floor(3 + tvlM / 100)));
  const size = Math.max(50, Math.round(5000 / tranches / 50) * 50);
  
  const programs: Record<string, {primary: string; secondary: string; hold: string}> = {
    'dexs': { primary: 'Provide liquidity to core pools on ' + primaryChain + '; target the highest-fee 0.3-1% pools.', secondary: 'Rotate into new incentivized pools weekly; track gauge votes if a ve-token exists.', hold: 'Hold LP positions 4-8 weeks to qualify for volume-based rewards.' },
    'derivatives': { primary: 'Trade perpetuals on ' + primaryChain + '; post margin and generate volume via maker/taker orders.', secondary: 'Stake the protocol token (if any) for fee discounts; run basis trades against spot.', hold: 'Maintain open interest 6-12 weeks; cycle positions every epoch.' },
    'yield': { primary: 'Deposit into the highest-APY vault on ' + primaryChain + '; prefer single-asset to avoid IL.', secondary: 'Move capital across strategies monthly; track points if the protocol runs a campaign.', hold: 'Stay deposited 3-6 months; compound weekly.' },
    'yield aggregator': { primary: "Allocate to the aggregator's top-strategy vault on " + primaryChain + '; check strategy risk scores.', secondary: 'Rebalance when the aggregator shifts strategy weights; harvest rewards to stable.', hold: 'Hold 2-4 months; aggregator rebalances handle rotation.' },
    'lending': { primary: 'Supply core assets (ETH, stable, BTC) on ' + primaryChain + '; borrow against supply to loop yield.', secondary: 'Monitor utilization and health factor; de-risk if utilization spikes.', hold: 'Cycle supply/borrow 4-8 weeks; close before any token event.' },
    'cdp': { primary: 'Mint the protocol stablecoin against ETH/BTC collateral on ' + primaryChain + '; deploy minted stable to farm.', secondary: 'Keep collateral ratio ≥200%; repay and remint to reset basis.', hold: 'Maintain positions 6-10 weeks; unwind before liquidation risk rises.' },
    'rwa': { primary: 'Mint tokenized treasury/credit on ' + primaryChain + '; hold for accrual and protocol activity.', secondary: 'Track redemption windows; ladder maturities across products.', hold: 'Hold 3-6 months; RWA tokens often have lockups.' },
    'liquid staking': { primary: 'Stake native token via the protocol on ' + primaryChain + '; receive LST and deploy it.', secondary: 'Deploy LST into lending or DEX LP to stack yield; track unstaking queues.', hold: 'Stay staked 8-12 weeks; LST value accrues continuously.' },
    'restaking': { primary: 'Restake ETH/LST via the protocol on ' + primaryChain + '; opt into AVSs with live slashing.', secondary: 'Diversify across AVS categories; monitor operator performance.', hold: 'Commit 12-24 weeks; restaking rewards compound slowly.' },
    'bridge': { primary: 'Bridge assets through the protocol on ' + primaryChain + '; use canonical routes for volume.', secondary: 'Pair bridging with LP on destination chain; track fee rebates.', hold: 'Cycle 2-4 weeks per bridge leg; volume is the signal.' },
    'canonical bridge': { primary: 'Bridge via the official bridge on ' + primaryChain + '; use standard deposit/withdraw.', secondary: 'Combine with L2 farming on the destination chain; track finality windows.', hold: 'Hold bridged assets 4-8 weeks on the target chain.' },
    'risk curators': { primary: 'Deposit into curated vaults on ' + primaryChain + '; the curator manages strategy allocation.', secondary: 'Track curator performance metrics; reallocate if Sharpe drops.', hold: 'Stay 2-4 months; curator handles rotation.' },
    'onchain capital allocator': { primary: "Allocate to the allocator's flagship strategy on " + primaryChain + '; monitor capital deployment.', secondary: 'Follow on-chain proposals for new allocations; exit if mandate shifts.', hold: 'Hold 3-6 months; allocators move deliberately.' },
    'basis trading': { primary: 'Run cash-and-carry on ' + primaryChain + '; short perp vs spot long on the same asset.', secondary: 'Roll funding legs each 8h; hedge delta via spot.', hold: 'Maintain until funding annualizes <5%; typically 4-8 weeks.' },
    'staking pool': { primary: 'Stake via the pool on ' + primaryChain + '; compound rewards into the pool.', secondary: 'Diversify across validators if the pool delegates.', hold: 'Stay staked 8-12 weeks; unstaking queues vary.' },
    'chain': { primary: "Use the chain's native dApps on " + primaryChain + '; focus on DEX and lending activity.', secondary: 'Track chain-specific incentive programs; bridge back to Ethereum periodically.', hold: 'Cycle 2-6 weeks per dApp; chain activity is the metric.' },
    'payments': { primary: 'Send/receive via the protocol on ' + primaryChain + '; generate transaction volume.', secondary: 'Integrate with merchant flows if available; track fee rebates.', hold: 'Sustain weekly volume 4-8 weeks; consistency matters.' },
    'insurance': { primary: 'Buy cover for a position on ' + primaryChain + '; also provide capital to the pool.', secondary: 'Track capacity utilization; rebalance cover as positions change.', hold: 'Hold cover 4-12 weeks; capital providers stay longer.' },
    'governance incentives': { primary: 'Delegate voting power on ' + primaryChain + '; participate in active proposals.', secondary: 'Claim incentive rewards each epoch; compound into delegation.', hold: 'Stay delegated 8-16 weeks; governance cycles are slow.' },
    'prediction market': { primary: 'Provide liquidity to markets on ' + primaryChain + '; focus on high-volume events.', secondary: 'Trade directional positions with edge; manage expiry risk.', hold: 'Cycle per event (days-weeks); markets resolve quickly.' },
    'indexes': { primary: 'Mint the index token on ' + primaryChain + '; hold for diversified exposure.', secondary: 'Track rebalance dates; redeem if methodology shifts.', hold: 'Hold 3-6 months; index tokens are passive.' },
    'stablecoin wrapper': { primary: 'Wrap/unwrap the stablecoin on ' + primaryChain + '; use wrapped version in DeFi.', secondary: 'Track peg stability; redeem if deviation exceeds threshold.', hold: 'Cycle 2-4 weeks; wrapping is low-effort.' },
    'leveraged farming': { primary: 'Open leveraged LP position on ' + primaryChain + '; keep leverage ≤3x.', secondary: 'Monitor liquidation price; de-lever if volatility spikes.', hold: 'Short cycles 2-4 weeks; high maintenance.' },
    'uncollateralized lending': { primary: 'Supply to credit vaults on ' + primaryChain + '; assess borrower quality.', secondary: 'Diversify across vaults; track repayment rates.', hold: 'Commit 6-12 weeks; credit cycles are long.' },
    'liquidity manager': { primary: "Deposit into the manager's active LP strategy on " + primaryChain + '; track rebalances.', secondary: 'Monitor range efficiency; exit if impermanent loss dominates.', hold: 'Stay 3-6 weeks; managers rebalance frequently.' },
    'dual-token stablecoin': { primary: 'Mint the stablecoin and its governance token on ' + primaryChain + '; farm both.', secondary: 'Balance collateral ratio; stake governance token for yield.', hold: 'Hold 4-8 weeks; dual tokens add complexity.' },
    'anchor btc': { primary: 'Deposit BTC via the protocol on ' + primaryChain + '; earn yield on bridged BTC.', secondary: 'Track bridge risk; diversify across BTC products.', hold: 'Stay 6-12 weeks; BTC yield is modest.' },
    'decentralized btc': { primary: "Use the protocol's trust-minimized BTC bridge on " + primaryChain + '.', secondary: 'Deploy bridged BTC into lending or LP; track settlement proofs.', hold: 'Hold 8-16 weeks; trust-minimized paths are slower.' },
    'collateral markets': { primary: 'Supply collateral to the market on ' + primaryChain + '; borrow against it.', secondary: 'Monitor oracle freshness; reduce leverage if volatility rises.', hold: 'Cycle 4-8 weeks; collateral health is key.' },
    'crypto card issuer': { primary: 'Spend via the card on ' + primaryChain + '; generate interchange volume.', secondary: 'Track cashback rewards; route spend to maximize categories.', hold: 'Sustain monthly spend 3-6 months; volume is the signal.' },
    'farm': { primary: "Deposit into the farm's incentive pools on " + primaryChain + '; harvest daily.', secondary: 'Rotate to new pools as emissions shift; sell rewards to stable.', hold: 'Cycle 2-4 weeks per pool; farm emissions decay fast.' },
    'cex': { primary: 'Not applicable: CEX products are excluded from the radar.', secondary: '', hold: '' },
  };
  const key = Object.keys(programs).find(k => cat.includes(k)) || '';
  const prog = programs[key] || { 
    primary: `Use the protocol on ${primaryChain} for its core activity (${p.category}); generate on-chain activity.`,
    secondary: 'Track protocol announcements for new incentive programs; move capital to where activity is measured.',
    hold: 'Maintain positions 4-8 weeks; the radar does not promise a token, only that activity builds a record.'
  };
  
  const steps: FarmStep[] = [];
  steps.push({
    text: `Read ${p.name}'s own docs and the DefiLlama record (TVL $${tvlM.toFixed(1)}M, 7d ${p.change_7d?.toFixed(1) || '?'}%, listed ${p.listed_at || 'unknown'}) to confirm pre-token status and what on-chain actions count.`,
    cost: '$0 (research)',
    time: '15-30 min'
  });
  const chainOrder = p.chains.slice().sort((a,b) => {
    const ga = ['Solana','Hyperliquid L1','Monad','Plasma','Base','Arbitrum','Optimism','Binance','Unichain','Berachain','Polygon','Avalanche','Linea','Scroll','Mantle','Blast','Zora'].indexOf(a);
    const gb = ['Solana','Hyperliquid L1','Monad','Plasma','Base','Arbitrum','Optimism','Binance','Unichain','Berachain','Polygon','Avalanche','Linea','Scroll','Mantle','Blast','Zora'].indexOf(b);
    const va = ga>=0?ga:999, vb = gb>=0?gb:999;
    return va - vb;
  });
  steps.push({
    text: `Pick the cheapest chain for farming: ${chainOrder.slice(0,3).join(' → ')} (gas ${gasNote}). Ethereum mainnet only if no viable L2/alt route.`,
    cost: '$0 (routing)',
    time: '5 min'
  });
  steps.push({
    text: `Size the position: ${tranches} tranches of ≈$${size.toLocaleString()} each (≈$${(tranches*size).toLocaleString()} in all), a ticket that stays cheap to move when gas spikes. Keep at least half your capital in reserve to average in if TVL dips.`,
    cost: `$${(tranches*size).toLocaleString()}`,
    time: 'Ongoing'
  });
  steps.push({ text: prog.primary, cost: `gas ${gasNote} per tx`, time: prog.hold ? prog.hold : '4-8 weeks' });
  if (prog.secondary) {
    steps.push({ text: prog.secondary, cost: `gas ${gasNote} per tx`, time: 'ongoing' });
  }
  steps.push({
    text: `Log every tx (hash, date, action, gas) in a spreadsheet; tag with protocol slug and chain. This record is your audit trail if a token launches and eligibility is checked.`,
    cost: '$0 (discipline)',
    time: '5 min per session'
  });
  steps.push({
    text: `No token is promised. Treat any reward as upside, not a claim. Unwind if TVL drops >50%, the protocol pauses, or a token launches with unfavorable terms. Keep capital liquid enough to exit in <24h on the chosen chain.`,
    cost: '$0 (risk control)',
    time: 'Ongoing'
  });
  
  return steps.slice(0, 12).map(st => `${st.text} (cost: ${st.cost}; time: ${st.time})`);
  }

/** Empirical token-launch odds from the snapshot: P(token exists | features). */
function oddsOf(p: SnapshotProtocol, asOf: string, snapshot: Snapshot): number {
  const age = ageDays(asOf, p.listed_at);
  if (age === null) return 0.1;
  const tvlM = p.tvl_usd / 1e6;
  let ageBin = age < 30 ? 0 : age < 90 ? 1 : age < 180 ? 2 : age < 360 ? 3 : 4;
  let tvlBin = tvlM < 1 ? 0 : tvlM < 10 ? 1 : tvlM < 100 ? 2 : tvlM < 1000 ? 3 : 4;
  let live = 0, pre = 0;
  for (const q of snapshot.protocols) {
    const qAge = ageDays(asOf, q.listed_at);
    if (qAge === null) continue;
    let qAgeBin = qAge < 30 ? 0 : qAge < 90 ? 1 : qAge < 180 ? 2 : qAge < 360 ? 3 : 4;
    const qTvlM = q.tvl_usd / 1e6;
    let qTvlBin = qTvlM < 1 ? 0 : qTvlM < 10 ? 1 : qTvlM < 100 ? 2 : qTvlM < 1000 ? 3 : 4;
    if (qAgeBin === ageBin && qTvlBin === tvlBin) {
      if (!isPreToken(q)) live++; else pre++;
    }
  }
  const total = live + pre;
  if (total < 5) {
    let gl = 0, gp = 0;
    for (const q of snapshot.protocols) {
      const qAge = ageDays(asOf, q.listed_at);
      if (qAge === null) continue;
      if (qAge >= 360) { if (!isPreToken(q)) gl++; else gp++; }
    }
    const gt = gl + gp;
    return gt > 0 ? gl / gt : 0.15;
  }
  return Math.max(0.01, Math.min(0.95, live / total));
}

/** Held-out validation on live peers: 80/20 split, baseline, placebo. */
function validate(curve: { slope: number; intercept: number }, peers: Array<{tvl: number; ratio: number}>) {
  const n = peers.length;
  if (n < 10) return null;
  const idx = Array.from({length: n}, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(((i * 1664525 + 1013904223) % 4294967296) / 4294967296 * (i + 1));
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  const split = Math.floor(0.8 * n);
  const train = idx.slice(0, split), test = idx.slice(split);
  const trX = train.map(i => Math.log(peers[i].tvl));
  const trY = train.map(i => Math.log(peers[i].ratio));
  const tr = theilSen(trX, trY);
  let mae = 0, mdap = 0;
  for (const i of test) {
    const pred = Math.exp(tr.intercept + tr.slope * Math.log(peers[i].tvl));
    const err = Math.abs(pred - peers[i].ratio) / peers[i].ratio;
    mae += err;
    mdap = Math.max(mdap, err);
  }
  mae /= test.length;
  const med = statisticsMedian(test.map(i => peers[i].ratio));
  let baseMae = 0;
  for (const i of test) baseMae += Math.abs(med - peers[i].ratio) / peers[i].ratio;
  baseMae /= test.length;
  const shY = [...trY].sort(() => Math.random() - 0.5);
  const pl = theilSen(trX, shY);
  let plMae = 0;
  for (const i of test) {
    const pred = Math.exp(pl.intercept + pl.slope * Math.log(peers[i].tvl));
    plMae += Math.abs(pred - peers[i].ratio) / peers[i].ratio;
  }
  plMae /= test.length;
  return {
    n,
    train: train.length,
    test: test.length,
    slope: tr.slope,
    intercept: tr.intercept,
    mae: Math.round(mae * 10000) / 10000,
    baseline_mae: Math.round(baseMae * 10000) / 10000,
    placebo_mae: Math.round(plMae * 10000) / 10000,
    rsd_log: rsdLog(trX, trY, tr.slope, tr.intercept),
  };
}

/** Farm verdict: expected $/hour, payback, ROI. */
function farmVerdict(p: SnapshotProtocol, implied: number, odds: number, model: ModelConstants): { ev: number; hours: number; cost: number; net_per_hour: number; payback_days: number; roi: number } {
  const tvlM = p.tvl_usd / 1e6;
  const airdropPct = 0.02;
  const ev = implied * airdropPct * odds;
  const tranches = Math.max(3, Math.min(8, Math.floor(3 + tvlM / 100)));
  const size = Math.max(50, Math.round(5000 / tranches / 50) * 50);
  const capital = tranches * size;
  const primaryChain = p.chains[0] || 'Ethereum';
  const isEVM = ['Ethereum','Base','Arbitrum','Optimism','Binance','Polygon','Avalanche','Linea','Scroll','Mantle','Blast','Zora','Unichain','Berachain','Monad','Hyperliquid L1','Plasma'].includes(primaryChain);
  const gasPerTx = primaryChain === 'Ethereum' ? 3 : isEVM ? 0.05 : 0.001;
  const txPerWeek = 3;
  const weeks = 8;
  const cost = capital * 0.001 + txPerWeek * weeks * gasPerTx;
  const hours = txPerWeek * weeks * 0.25;
  const net = ev - cost;
  const netPerHour = hours > 0 ? net / hours : 0;
  const paybackDays = netPerHour > 0 ? cost / (netPerHour * 24) : 999;
  const roi = cost > 0 ? net / cost : 0;
  return { ev: Math.round(ev), hours: Math.round(hours), cost: Math.round(cost), net_per_hour: Math.round(netPerHour * 100) / 100, payback_days: Math.round(paybackDays), roi: Math.round(roi * 10000) / 10000 };
}

/** Compute implied value and breakdown for one protocol. */
function scoreProtocol(p: SnapshotProtocol, asOf: string, bands: BandCal[], cats: Map<string, CatCal>, curve: { slope: number; intercept: number }, model: ModelConstants, snapshot: Snapshot) {
  const age = ageDays(asOf, p.listed_at);
  const baseMultiple = fitRatio(p.tvl_usd, curve, model.band_base_floor, model.band_base_ceil);
  const base = p.tvl_usd * baseMultiple;

  const rawGrowth = finite(p.change_7d, 0);
  const growthPct = clamp(rawGrowth, model.growth_floor, model.growth_cap);
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;

  const catCal = cats.get(p.category || 'None');
  const catFactor = catCal ? catCal.factor : 1.0;

  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult = model.maturity_floor + (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;

  const implied = Math.max(1, Math.round(base * catFactor * growthMult * maturityMult));

  const bandIdx = bands.findIndex(b => b.lo <= p.tvl_usd && p.tvl_usd < b.hi);
  const bandInfo = bandIdx >= 0 ? bands[bandIdx] : null;

  const odds = oddsOf(p, asOf, snapshot);
  const fv = farmVerdict(p, implied, odds, model);

  return {
    implied,
    baseMultiple,
    growthPct,
    growthMult,
    maturityMult,
    age,
    bandBase: bandInfo ? bandInfo.ratio : baseMultiple,
    bandN: bandInfo ? bandInfo.n : 0,
    bandLabel: bandInfo ? `${bandInfo.lo===0?'<':''}${(bandInfo.lo/1e6).toFixed(bandInfo.lo>=1e6?1:0)}M-${bandInfo.hi===Infinity?'∞':(bandInfo.hi/1e6).toFixed(1)}M` : '?',
    catFactor,
    catN: catCal ? catCal.n : 0,
    odds: Math.round(odds * 10000) / 10000,
    expected_value: fv.ev,
    net_per_hour: fv.net_per_hour,
    payback_days: fv.payback_days,
    roi: fv.roi,
  };
}

/** Parse the sealed snapshot JSON (exactly the ten fields per protocol). */
export function parseSnapshot(text: string): Snapshot {
  const o = JSON.parse(text);
  const protocols: SnapshotProtocol[] = o.protocols.map((p: any) => ({
    slug: String(p.slug),
    name: String(p.name),
    category: typeof p.category === 'string' ? p.category : null,
    chains: Array.isArray(p.chains) ? p.chains.map(String) : [],
    tvl_usd: typeof p.tvl_usd === 'number' && Number.isFinite(p.tvl_usd) ? p.tvl_usd : 0,
    change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
    mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
    listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
    gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
    symbol: typeof p.symbol === 'string' ? p.symbol : null,
  }));
  return {
    as_of: String(o.as_of),
    source: String(o.source),
    floor_usd: typeof o.floor_usd === 'number' ? o.floor_usd : 50_000_000,
    protocols,
    watchlist: Array.isArray(o.watchlist) ? o.watchlist.map(String) : [],
  };
}

/** Build the ranked board and the dashboard dataset. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const { bands, cats: catList, curve, peers, validation } = calibrate(snapshot, MODEL);
  const catMap = new Map(catList.map(c => [c.name, c]));
  
  // Rankable pre-token protocols
  const rankable = snapshot.protocols.filter(isRankable);
  const watchlistSet = new Set(snapshot.watchlist);
  const watchlistRows = snapshot.watchlist
    .map(slug => snapshot.protocols.find(p => p.slug === slug))
    .filter((p): p is SnapshotProtocol => p !== undefined);
  const early = rankable
    .filter(p => !watchlistSet.has(p.slug) && p.tvl_usd < snapshot.floor_usd)
    .sort((a,b) => b.tvl_usd - a.tvl_usd);
  
  // Score all board candidates
  const candidates = [...watchlistRows, ...early];
  const scored = candidates.map(p => {
    const s = scoreProtocol(p, snapshot.as_of, bands, catMap, curve, MODEL, snapshot);
    const steps = farmPlan(p, s.implied, MODEL);
    return {
      p, s, steps
    };
  });
  
  // Sort by implied value desc, break ties by TVL desc, then slug
  scored.sort((a,b) => {
    if (b.s.implied !== a.s.implied) return b.s.implied - a.s.implied;
    if (b.p.tvl_usd !== a.p.tvl_usd) return b.p.tvl_usd - a.p.tvl_usd;
    return a.p.slug.localeCompare(b.p.slug);
  });
  
  // Assign ranks
  const board: BoardRow[] = scored.map((item, i) => {
    const { p, s, steps } = item;
    return {
      rank: i + 1,
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      mcap_usd: p.mcap_usd,
      listed_at: p.listed_at,
      gecko_id: p.gecko_id,
      symbol: p.symbol,
      token_status: 'pre-token',
      age_days: s.age,
      implied_value_usd: s.implied,
      model: {
        base_multiple: s.baseMultiple,
        growth_pct: s.growthPct,
        growth_multiplier: s.growthMult,
        maturity_multiplier: s.maturityMult,
        age_days: s.age,
        band: s.bandLabel,
        band_base: s.bandBase,
        band_n: s.bandN,
        category_factor: s.catFactor,
        category_n: s.catN,
        momentum_multiplier: s.growthMult,
      },
      farm_steps: steps,
    };
  });
  
  // Live set (market value, not modeled)
  const liveProtocols = snapshot.protocols.filter(p => !isPreToken(p));
  const live = liveProtocols
    .filter(p => p.mcap_usd !== null && p.tvl_usd > 0)
    .sort((a,b) => (b.mcap_usd || 0) - (a.mcap_usd || 0))
    .slice(0, 60)
    .map(p => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      mcap_over_tvl: p.mcap_usd! / p.tvl_usd,
    }));
  
  // Excluded: above floor, rankable, not on watchlist
  const excluded = rankable
    .filter(p => !watchlistSet.has(p.slug) && p.tvl_usd >= snapshot.floor_usd)
    .sort((a,b) => b.tvl_usd - a.tvl_usd)
    .map(p => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      tvl_usd: p.tvl_usd,
      reason: exclusionReason(p),
    }));

  // Full universe: every one of the 758 protocols lands in exactly one lane.
  const liveWithToken = snapshot.protocols.filter(p => !isPreToken(p));
  const aboveFloor = rankable
    .filter(p => !watchlistSet.has(p.slug) && p.tvl_usd >= snapshot.floor_usd)
    .sort((a,b) => b.tvl_usd - a.tvl_usd);
  const houseRule = snapshot.protocols.filter(p => isPreToken(p) && !isRankable(p));
  const lanes = [
    { key: 'ranked', name: 'Ranked board', count: board.length, note: 'pre-token, below the $50M house threshold or on the watchlist: ranked by implied launch value' },
    { key: 'above_floor', name: 'Pre-token above the threshold', count: aboveFloor.length, note: 'pre-token and already large enough to clear the $50M bar: shown with their status, not ranked' },
    { key: 'live', name: 'Live token', count: liveWithToken.length, note: 'already trades, so the market prices it: mcap over TVL is measured, not modelled' },
    { key: 'house_rule', name: 'House-rule excluded', count: houseRule.length, note: 'CEX listings and versioned copies (V2/V3 of an earlier protocol), per the kit rules' },
  ];
  const laneSum = lanes.reduce((a, l) => a + l.count, 0);
  const universe = {
    total: snapshot.protocols.length,
    lanes,
    lane_sum: laneSum,
    accounted: laneSum === snapshot.protocols.length,
    set_aside: aboveFloor.length + houseRule.length,
    above_floor: aboveFloor.map(p => ({ slug: p.slug, name: p.name, category: p.category, tvl_usd: p.tvl_usd, listed_at: p.listed_at })),
    house_rule: houseRule.map(p => ({ slug: p.slug, name: p.name, category: p.category, tvl_usd: p.tvl_usd, reason: p.category === 'CEX' ? 'CEX listing' : 'versioned copy' })),
  };

  const scoredMap = new Map(scored.map(it => [it.p.slug, it.s]));
  
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model: MODEL,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    watchlist: snapshot.watchlist.slice(),
    board_size: board.length,
    early_size: early.length,
    live_size: live.length,
    rows: board.map(r => {
      const s = scoredMap.get(r.slug)!;
      return {
        rank: r.rank,
        slug: r.slug,
        name: r.name,
        category: r.category,
        chains: r.chains,
        tvl_usd: r.tvl_usd,
        change_7d: r.change_7d,
        mcap_usd: r.mcap_usd,
        listed_at: r.listed_at,
        age_days: r.age_days,
        implied_value_usd: r.implied_value_usd,
        base_multiple: r.model.base_multiple,
        growth_multiplier: r.model.growth_multiplier,
        maturity_multiplier: r.model.maturity_multiplier,
        band: r.model.band,
        band_base: r.model.band_base,
        band_n: r.model.band_n,
        category_factor: r.model.category_factor,
        category_n: r.model.category_n,
        odds: s ? s.odds : 0.1,
        expected_value: s ? s.expected_value : 0,
        net_per_hour: s ? s.net_per_hour : 0,
        payback_days: s ? s.payback_days : 999,
        roi: s ? s.roi : 0,
        farm_steps: r.farm_steps,
      };
    }),
    live,
    calibration: {
      bands,
      categories: catList,
      curve,
    },
    peers,
    validation: validation || undefined,
    universe,
    excluded,
  };
  
  return { board, radar };
}

/** Why a board is not one the gate will take. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map(r => r.slug));
  const missing = snapshot.watchlist.filter(s => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length===1?'':'s'}: ${missing.slice(0,5).join(', ')}`;
  const ranks = board.map(r => r.rank).sort((a,b)=>a-b);
  for (let i=0;i<ranks.length;i++) if (ranks[i] !== i+1) return `rank ${i+1} is ${ranks[i]}`;
  for (let i=1;i<board.length;i++) if (board[i].implied_value_usd > board[i-1].implied_value_usd) return `row ${i+1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0].implied_value_usd === board[board.length-1].implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0].implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const st of steps) if (st.length < 20 || st.length > 600) return `${r.slug} has a farm step of ${st.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact rows.js: the dashboard's data as columnar tab-separated rows. */
export function rowsScript(radar: RadarData): string {
  const cats = radar.calibration.categories;
  const catIdx = new Map(cats.map((c, i) => [c.name, i]));
  const bandData = radar.calibration.bands.map(b => [b.lo, b.hi, b.n, Math.round(b.ratio * 10000) / 10000]);
  const catData = cats.map(c => [c.name, c.n, Math.round(c.factor * 10000) / 10000]);
  const curve = radar.calibration.curve;
  const peers = (radar.peers || []).map(p => [Math.round(p.tvl / 1e6), p.ratio]);
  const MODEL = radar.model;
  const M = {
    growth_weight: MODEL.growth_weight,
    growth_floor: MODEL.growth_floor,
    growth_cap: MODEL.growth_cap,
    maturity_floor: MODEL.maturity_floor,
    maturity_range: MODEL.maturity_range,
    maturity_days: MODEL.maturity_days,
    unknown_age_days: MODEL.unknown_age_days,
    band_base_floor: MODEL.band_base_floor,
    band_base_ceil: MODEL.band_base_ceil,
    cat_factor_floor: MODEL.cat_factor_floor,
    cat_factor_ceil: MODEL.cat_factor_ceil,
  };
  const lines = radar.rows.map(r => {
    const cat = r.category || 'None';
    const chains = (r.chains || []).slice(0, 3).join(',');
    const chg = r.change_7d === null ? '' : r.change_7d.toFixed(2);
    const age = r.age_days === null ? '' : r.age_days;
    const odds = r.odds === undefined ? '' : r.odds.toFixed(4);
    const ev = r.expected_value === undefined ? '' : Math.round(r.expected_value).toString();
    const nph = r.net_per_hour === undefined ? '' : Math.round(r.net_per_hour).toString();
    const pb = r.payback_days === undefined ? '' : r.payback_days.toFixed(1);
    const roi = r.roi === undefined ? '' : r.roi.toFixed(1);
    return [r.rank, r.slug, r.name, catIdx.get(cat) ?? -1, chains, r.tvl_usd, chg, age, r.implied_value_usd, odds, ev, nph, pb, roi].join('\t');
  });
  const rowsBlock = lines.join('\n');
  const payload = {
    s: 'makefun/radar-rows/3',
    a: radar.as_of,
    r: radar.source,
    f: radar.floor_usd,
    v: radar.model_version,
    c: { s: curve.slope, i: curve.intercept, p: curve.peers, r: Math.round(curve.rsd_log * 10000) / 10000 },
    m: M,
    b: bandData,
    k: catData,
    w: radar.watchlist,
    p: peers,
    d: rowsBlock,
    u: radar.universe,
    vd: radar.validation,
  };
  return 'window.RADAR=' + JSON.stringify(payload) + '\n';
}

/** Legacy data.js for compatibility (full radar object). */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)}\n`;
}
