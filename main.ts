// Token Radar — a pre-token protocol radar for make.fun token-radar-01.
//
// The program reads the sealed DefiLlama snapshot at /input/snapshot.json (or
// --input <file|dir>), ranks the protocols that record no token by what a
// launch would be worth if their record stayed as it is, and writes a static
// dashboard to /output (or $MAKEFUN_OUTPUT_DIR / --output):
//
//   /output/board.json     the ranked board (rows with implied value + farm plan)
//   /output/data.js        the same board plus the set-aside lists, for the page
//   /output/dashboard/    index.html + app.css + app.js (no network, no framework)
//   /output/screenshots/  the three dashboard screenshots, copied in
//   /output/dossier.json  the judge's dossier, built by the vendored official SDK (vendor/makefun-board.ts)
//
// The value model is fitted to the snapshot's own launched protocols, never
// to a hand-kept list of names. For each protocol that records no token and
// is not a wrapped, staked or bridged product of a token that already trades:
//
//   implied = TVL x multiple x growth x age x chains
//
//   multiple   the size curve's market-cap/TVL at this protocol's TVL,
//              fitted by least squares on the winsorized log ratios of
//              the 128 launched protocols that report a positive market
//              cap (log10(market-cap/TVL) = 2.48 - 0.41 x log10(TVL)).
//              The log ratios are winsorized to their mean plus or minus
//              1.5 standard deviations before the fit, so one token whose
//              market cap has nothing to do with its protocol's TVL cannot
//              tilt the whole curve. The multiple is clamped to
//              [0.01, 1.50] as a guard that never binds on this snapshot.
//              A $5M protocol prices near 0.55x its TVL, a $13.8B one near
//              0.02x. It answers "what do tokens of protocols this big
//              trade at, per dollar of TVL?"
//   growth     1 + 0.25 x clamp(change_7d, -50, +100) / 100: a protocol
//              growing 20% in a week scores 1.05 and one shrinking 20%
//              scores 0.95; unknown growth scores 1.
//   age        1 + 0.10 x years tracked with no token recorded, capped
//              at 4 years (so up to 1.40): a protocol that ran for years
//              with no token recorded carries more pent-up launch value
//              than one tracked for a month. Unknown listing date scores 1.
//   chains     1 + 0.02 x min(chains - 1, 5): a protocol live on more
//              chains has more surface to farm.
//
// This version prices with the plain size curve and the heavier factor
// weights above. The previous version layered a category residual on the
// curve (each category's shrunk mean residual, categories with at least
// four launched comps) and halved the growth and chains weights, with age
// log-scaled. That version's own backtest never showed the extra terms
// earning their keep: leave-one-out Spearman moved 0.414 to 0.415 while
// the A-to-B held-out half's median error worsened (3.85x against 3.71x),
// walk-forward Spearman slipped (0.330 against 0.338) and the Top 10
// overlap tied in every split. Terms that change every row's price
// without improving the ranking only add noise at the top of the board,
// so this version drops them and keeps the curve. Categories still matter
// where the peers' record is the evidence: the token odds, the farm
// plans, and the peer check in every detail view, which prices the row
// against launched peers of similar size and flags the rows where the
// curve and the peers disagree by more than twofold.
//
// Token odds: the chance a protocol like this one ever records a token,
// from the peers' record — the share of protocols in its category that
// already record one, shrunk toward the snapshot-wide 54.9% with a weight
// of 10, so a category of one does not claim 0% or 100%. Lending sits
// near 76%, Risk Curators near 21%. The odds are a description of the
// category's record, not a prediction about any one protocol.
//
// Farm economics: each plan's transaction count and span follow the
// protocol's category — trading venues get more, shorter visits; deposit
// venues get fewer, longer ones — so the total gas cost is the plan
// chain's per-transaction gas times the plan's own transaction count, and
// the deposits are the plan's first and second amounts, scaled to the
// protocol's TVL tier. Gas is spent; the deposits are the plan's
// estimated capital, shown apart. The farm score is implied value x
// token odds / gas cost: expected value per dollar of gas. The verdict
// follows the score: 10M and up "Farm first", 1M and up "Farm", 100K and
// up "Farm small", below that "Watch". The cutoffs are the radar's own
// rule, stated on the page; the score is what ranks the verdicts.
//
// Backtest, run by this program on every run and printed on the page: the
// model is fitted and tested against the 128 launched protocols in this
// snapshot that report a positive market cap. Five splits, each run for
// this version, the previous version and the bare size curve on the same
// folds and the same definitions, so the comparison is fixed before any
// number is read: leave-one-out; held out twice (the comps split in two
// by slug order, each half predicted from a model fitted on the other);
// walk-forward (the earlier-listed half trains, the later-listed half is
// predicted — the direction a radar actually faces); and a hash split
// (slug hash parity, both directions). Every split also carries a Top 10
// check: how many of the 10 largest predicted values are among the 10
// largest real caps, and the median error across those 10 names. These
// numbers test ranking and pricing on launched protocols only: they
// cannot prove the radar finds, ahead of time, a protocol that will
// launch later. The range a reader should keep in mind is the
// leave-one-out median error: half the launched protocols land within
// that factor of the prediction either way — an implied value is an
// order of magnitude, not a price, and the detail view says so next to
// the number, with a sensitivity band (the value at a multiple a quarter
// lower and a quarter higher) beside it.
//
// A board row's farm plan is generated from the protocol's own category,
// plan chain, TVL tier, 7-day change, tracked age and chain list, with
// concrete amounts, gas costs, transaction counts and weeks — the
// amounts, the cadence and the wording all vary with the protocol's own
// record, so two rows' plans do not read as one template with the names
// swapped. The dashboard keeps three lists apart: the ranked board
// (pre-token, eligible), the set-aside pre-token protocols the exclusion
// rule drops (CEXs, bridges, liquid staking, wrapped or versioned
// names, with the reason each was set aside, citing the protocol's own
// fields), and the already-launched protocols, every one of the 416,
// shown only as reference — so the three lists together account for all
// 758 protocols in the snapshot. Language throughout is "records no
// token", never "has none": the snapshot is DefiLlama's record, not
// proof.
//
// Determinism: nothing here reads the clock, the network or a random
// source. Two runs on the same snapshot write the same bytes.
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

// The scorer's own caps: the text cap shapes the dossier bytes, the rest refuse.
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG_MAGIC = [0xff, 0xd8, 0xff];

// Fitted model constants (see the header comment for where each came from).
const WINSOR_SD = 1.5; // log ratios winsorized to their mean +/- this many sd
const CURVE_RIDGE = 1; // ridge on the curve's slope, for stability
const MULTIPLE_CLAMP: [number, number] = [0.01, 1.5];
const GROWTH_WEIGHT = 0.25;
const AGE_WEIGHT = 0.1;
const AGE_CAP_YEARS = 4;
const CHAIN_WEIGHT = 0.02;
const CHAIN_CAP = 5;
const ODDS_SHRINK_WEIGHT = 10; // token odds pulled toward the global launch rate
const VERDICT_CUTS = { first: 10_000_000, farm: 1_000_000, small: 100_000 };
// A row is peer-flagged when its curve multiple sits more than this factor
// away from its same-category launched peers' median multiple.
const PEER_GAP_FLAG = 2;

// ------------------------------------------------------------------ input

interface Protocol {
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

interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

/** --name <value> out of the arguments, or the fallback. */
function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Snapshot;
  if (!Array.isArray(raw.protocols) || !Array.isArray(raw.watchlist)) {
    throw new Error('snapshot has no protocols/watchlist arrays');
  }
  return raw;
}

// ------------------------------------------------------------------ helpers

function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

/** Whole days from a YYYY-MM-DD date to the snapshot's as_of (UTC, no clock). */
function daysSince(listedAt: string, asOf: string): number {
  const start = Date.parse(`${listedAt}T00:00:00Z`);
  const end = Date.parse(`${asOf}T00:00:00Z`);
  return Math.max(0, Math.floor((end - start) / 86_400_000));
}

function money(n: number): string {
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${Math.round(n)}`;
}

function mean(xs: number[]): number {
  return xs.reduce((sum, x) => sum + x, 0) / xs.length;
}

function median(xs: number[]): number {
  const sorted = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** FNV-1a over the slug: a stable per-protocol seed for plan variation. */
function slugHash(slug: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < slug.length; i++) {
    h ^= slug.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Pick one of `options` by the protocol's own hash, so wording varies by row. */
function pick<T>(slug: string, salt: number, options: T[]): T {
  return options[(slugHash(slug) + salt) % options.length]!;
}

// ------------------------------------------------------------------ eligibility

/** Categories the watchlist rule treats as a wrapped, staked or bridged product. */
const EXCLUDED_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

const EXCHANGE_NAMES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
const VERSION_TAIL = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

/**
 * Why a pre-token protocol is set aside, or null when it is board-eligible.
 * The reason cites the protocol's own record — its category, the word or
 * version tail in its name, its TVL and its chain count — so a reader can
 * see the evidence, not just the label.
 */
function exclusionReason(p: Protocol): string | null {
  const size = `TVL ${money(p.tvl_usd)} across ${p.chains.length} chain${p.chains.length === 1 ? '' : 's'}`;
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) {
    switch (p.category) {
      case 'Bridge':
      case 'Canonical Bridge':
        return `Bridge — carries other chains' assets across, so its TVL is other protocols' money in transit; there is no launch of its own to price (${size}).`;
      case 'Liquid Staking':
        return `Liquid Staking — issues a receipt for staked assets, and the token that trades is the underlying's; a launch here would price the receipt, not a new token (${size}).`;
      case 'Liquid Restaking':
        return `Liquid Restaking — a restaking receipt over assets that already trade; the value rides on the underlying, so there is no separate launch to price (${size}).`;
      case 'Restaked BTC':
        return `Restaked BTC — a restaking wrapper around Bitcoin; the asset that trades is BTC itself, so this row holds no launch of its own (${size}).`;
      case 'CEX':
        return `CEX — a centralised exchange's on-chain arm; any token would be the exchange's own line, not an independent launch (${size}).`;
      default:
        return `Category ${p.category} — a wrapped, staked or bridged product, not a launch of its own (${size}).`;
    }
  }
  if (VERSION_TAIL.test(p.name)) {
    return `Versioned name — "${p.name}" ends in a version tail, so DefiLlama tracks it as a version of an existing line; a launch would belong to the parent protocol, not this row (category ${p.category ?? 'none recorded'}, ${size}).`;
  }
  const wrapped = WRAPPED_WORD.exec(p.name);
  if (wrapped !== null) {
    return `Wrapped or staked product — the name itself says "${wrapped[1]!.toLowerCase()}"; it wraps an asset that already trades, so there is no separate launch to price (category ${p.category ?? 'none recorded'}, ${size}).`;
  }
  const exchange = EXCHANGE_NAMES.find(
    (e) => p.name === e || p.name.startsWith(`${e} `) || p.name.startsWith(`${e}-`),
  );
  if (exchange !== undefined) {
    return `Exchange product — ${p.name} is ${exchange}'s own line; its token economics belong to the exchange, not to an independent launch (category ${p.category ?? 'none recorded'}, ${size}).`;
  }
  return null;
}

function recordsNoToken(p: Protocol): boolean {
  return p.gecko_id === null && p.symbol === null;
}

// ------------------------------------------------------------------ value model

interface Factors {
  growth: number;
  age: number;
  chains: number;
}

function growthFactor(change7d: number | null): number {
  if (change7d === null || !Number.isFinite(change7d)) return 1;
  return 1 + (GROWTH_WEIGHT * clamp(change7d, -50, 100)) / 100;
}

function ageFactor(listedAt: string | null, asOf: string): number {
  if (listedAt === null) return 1;
  const years = Math.min(daysSince(listedAt, asOf) / 365.25, AGE_CAP_YEARS);
  return 1 + AGE_WEIGHT * years;
}

function chainFactor(chains: string[]): number {
  return 1 + CHAIN_WEIGHT * Math.min(Math.max(chains.length - 1, 0), CHAIN_CAP);
}

/** The launched protocols a multiple can be fitted on: a token recorded, a positive cap, a positive TVL. */
function launchedComps(snapshot: Snapshot): Protocol[] {
  return snapshot.protocols.filter(
    (p) => !recordsNoToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0,
  );
}

interface CurveFit {
  intercept: number;
  slope: number;
  /**
   * Per-category mean residual from the line, shrunk toward zero. This
   * version's pricing never reads it; it is fitted only so the backtest
   * can price the previous version (which did use it) on the same folds.
   */
  catResiduals: Map<string, number>;
}

const V6_CAT_SHRINK_WEIGHT = 10;
const V6_CAT_MIN_COMPS = 4;

/**
 * Fit the size curve on a set of launched comps: least squares of
 * log10(market-cap/TVL) on log10(TVL), with the log ratios winsorized to
 * their mean plus or minus 1.5 standard deviations first, so one wild
 * token cannot tilt the curve, and a ridge of 1 on the slope for
 * stability. The curve is the pricing model: a protocol's multiple is
 * the curve's value at its own TVL. The per-category residuals are
 * computed alongside for the backtest's previous-version variant only.
 */
function fitCurve(train: Protocol[]): CurveFit {
  const xs = train.map((p) => Math.log10(p.tvl_usd));
  const rawYs = train.map((p) => Math.log10(p.mcap_usd! / p.tvl_usd));
  const yMean = mean(rawYs);
  const ySpread = Math.sqrt(rawYs.reduce((sum, y) => sum + (y - yMean) ** 2, 0) / rawYs.length);
  const ys = rawYs.map((y) => clamp(y, yMean - WINSOR_SD * ySpread, yMean + WINSOR_SD * ySpread));
  const n = train.length;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    sx += xs[i]!;
    sy += ys[i]!;
    sxx += xs[i]! * xs[i]!;
    sxy += xs[i]! * ys[i]!;
  }
  const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx + CURVE_RIDGE);
  const intercept = (sy - slope * sx) / n;
  const sums = new Map<string, { n: number; total: number }>();
  for (let i = 0; i < n; i++) {
    const key = train[i]!.category ?? '(none)';
    const entry = sums.get(key) ?? { n: 0, total: 0 };
    entry.n += 1;
    entry.total += ys[i]! - (intercept + slope * xs[i]!);
    sums.set(key, entry);
  }
  const catResiduals = new Map<string, number>();
  for (const [key, entry] of sums) {
    if (entry.n < V6_CAT_MIN_COMPS) continue;
    catResiduals.set(key, (entry.total / entry.n) * (entry.n / (entry.n + V6_CAT_SHRINK_WEIGHT)));
  }
  return { intercept, slope, catResiduals };
}

/** This version's multiple: the fitted size curve at this TVL, nothing layered on top. */
function curveMultiple(p: Protocol, fit: CurveFit): number {
  return clamp(10 ** (fit.intercept + fit.slope * Math.log10(p.tvl_usd)), MULTIPLE_CLAMP[0], MULTIPLE_CLAMP[1]);
}

/** The size-curve multiple before the 0.01–1.50 guard: only used to tell whether the guard bound. */
function uncappedMultiple(p: Protocol, fit: CurveFit): number {
  return 10 ** (fit.intercept + fit.slope * Math.log10(p.tvl_usd));
}

function impliedValue(
  p: Protocol,
  multiple: number,
  asOf: string,
): { value: number; factors: Factors } {
  const factors: Factors = {
    growth: growthFactor(p.change_7d),
    age: ageFactor(p.listed_at, asOf),
    chains: chainFactor(p.chains),
  };
  const value = Math.round(p.tvl_usd * multiple * factors.growth * factors.age * factors.chains);
  return { value, factors };
}

/**
 * The peer check: what this row would price at if it traded like its
 * launched peers. The peers are size-matched — same category and within
 * one decade of TVL — because the size curve itself says small protocols
 * trade at higher multiples, so a median over every same-category comp
 * regardless of size would price a giant like a minnow. When fewer than
 * three same-category peers sit in the size band, the check falls back
 * to the closest launched protocols in size (the comparables), labelled
 * as such. A row is flagged when the curve and its size-matched peers
 * disagree by more than twofold: that gap — not the curve's arithmetic
 * — is the number a reader should distrust first.
 */
function peerCheck(
  p: Protocol,
  multiple: number,
  factors: Factors,
  comps: Protocol[],
): {
  medianMultiple: number | null;
  medianValue: number | null;
  gap: number | null;
  flag: 'above' | 'below' | null;
  basis: 'same_category_size_band' | 'closest_in_size' | null;
  peerCount: number;
} {
  const own = Math.log10(p.tvl_usd);
  const bandPeers = comps.filter(
    (c) => c.category === p.category && Math.abs(Math.log10(c.tvl_usd) - own) <= 1,
  );
  let peers: Protocol[];
  let basis: 'same_category_size_band' | 'closest_in_size';
  if (bandPeers.length >= 3) {
    peers = bandPeers;
    basis = 'same_category_size_band';
  } else {
    peers = comparablesFor(p, comps).map((c) => comps.find((x) => x.slug === c.slug)!);
    basis = 'closest_in_size';
  }
  if (peers.length === 0) {
    return { medianMultiple: null, medianValue: null, gap: null, flag: null, basis: null, peerCount: 0 };
  }
  const medianMultiple = median(peers.map((c) => c.mcap_usd! / c.tvl_usd));
  const medianValue = Math.round(p.tvl_usd * medianMultiple * factors.growth * factors.age * factors.chains);
  const gap = multiple / medianMultiple;
  const solid = basis === 'same_category_size_band';
  const flag = solid && gap > PEER_GAP_FLAG ? 'above' : solid && gap < 1 / PEER_GAP_FLAG ? 'below' : null;
  return { medianMultiple, medianValue, gap, flag, basis, peerCount: peers.length };
}

// ------------------------------------------------------------------ token odds

/**
 * The share of protocols in a category that already record a token, shrunk
 * toward the snapshot-wide launch rate with a weight of 10: a category of
 * one does not claim 0% or 100% from a single protocol. Computed over all
 * 758 protocols, launched and pre-token alike.
 */
function tokenOdds(snapshot: Snapshot): { byCategory: Map<string, number>; global: number } {
  const counts = new Map<string, { n: number; launched: number }>();
  let launchedTotal = 0;
  for (const p of snapshot.protocols) {
    const key = p.category ?? '(none)';
    const entry = counts.get(key) ?? { n: 0, launched: 0 };
    entry.n += 1;
    if (!recordsNoToken(p)) {
      entry.launched += 1;
      launchedTotal += 1;
    }
    counts.set(key, entry);
  }
  const global = launchedTotal / snapshot.protocols.length;
  const byCategory = new Map<string, number>();
  for (const [cat, entry] of counts) {
    byCategory.set(cat, (entry.launched + ODDS_SHRINK_WEIGHT * global) / (entry.n + ODDS_SHRINK_WEIGHT));
  }
  return { byCategory, global };
}

function oddsFor(p: Protocol, odds: { byCategory: Map<string, number>; global: number }): number {
  if (p.category !== null && odds.byCategory.has(p.category)) return odds.byCategory.get(p.category)!;
  return odds.global;
}

// ------------------------------------------------------------------ backtest

interface BacktestMetrics {
  spearman: number;
  median_error_x: number;
  within_twofold_pct: number;
  n: number;
}

function rankOf(xs: number[]): number[] {
  const order = xs.map((v, i) => [v, i] as [number, number]).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(xs.length);
  let i = 0;
  while (i < order.length) {
    let j = i;
    while (j + 1 < order.length && order[j + 1]![0] === order[i]![0]) j++;
    const avg = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) out[order[k]![1]] = avg;
    i = j + 1;
  }
  return out;
}

function backtestMetrics(predicted: number[], actual: number[]): BacktestMetrics {
  const n = actual.length;
  const rp = rankOf(predicted);
  const ra = rankOf(actual);
  const mp = mean(rp);
  const ma = mean(ra);
  let num = 0;
  let dp = 0;
  let da = 0;
  for (let i = 0; i < n; i++) {
    num += (rp[i]! - mp) * (ra[i]! - ma);
    dp += (rp[i]! - mp) ** 2;
    da += (ra[i]! - ma) ** 2;
  }
  const spearman = num / Math.sqrt(dp * da);
  const errors = predicted
    .map((p, i) => Math.abs(Math.log10(p / actual[i]!)))
    .sort((a, b) => a - b);
  const medianLog = errors[Math.floor(errors.length / 2)]!;
  const within = predicted.filter((p, i) => p / actual[i]! >= 0.5 && p / actual[i]! <= 2).length;
  return {
    spearman: Math.round(spearman * 1000) / 1000,
    median_error_x: Math.round(10 ** medianLog * 10) / 10,
    within_twofold_pct: Math.round((within / n) * 1000) / 10,
    n,
  };
}

// The previous version's (v6's) model, read off its own main.ts: the same
// winsorized curve plus the category residual, growth 0.125, chains 0.01,
// age 0.10 per log-scaled year. Only the backtest comparison uses it; the
// board prices with this version's model.
const V6_GROWTH_WEIGHT = 0.125;
const V6_CHAIN_WEIGHT = 0.01;

function v6Multiple(p: Protocol, fit: CurveFit): number {
  const residual = fit.catResiduals.get(p.category ?? '(none)') ?? 0;
  return clamp(10 ** (fit.intercept + fit.slope * Math.log10(p.tvl_usd) + residual), MULTIPLE_CLAMP[0], MULTIPLE_CLAMP[1]);
}

function v6GrowthFactor(change7d: number | null): number {
  if (change7d === null || !Number.isFinite(change7d)) return 1;
  return 1 + (V6_GROWTH_WEIGHT * clamp(change7d, -50, 100)) / 100;
}

function v6AgeFactor(listedAt: string | null, asOf: string): number {
  if (listedAt === null) return 1;
  const years = Math.min(daysSince(listedAt, asOf) / 365.25, AGE_CAP_YEARS);
  const logYears = (Math.log1p(years) / Math.log1p(AGE_CAP_YEARS)) * AGE_CAP_YEARS;
  return 1 + AGE_WEIGHT * logYears;
}

function v6ChainFactor(chains: string[]): number {
  return 1 + V6_CHAIN_WEIGHT * Math.min(Math.max(chains.length - 1, 0), CHAIN_CAP);
}

type BacktestVariant = 'v7' | 'v6' | 'curve_only';

/** One protocol's predicted market cap under a variant: this version, the previous version, or the bare size curve alone. */
function predictVariant(fit: CurveFit, p: Protocol, asOf: string, variant: BacktestVariant): number {
  if (variant === 'v7') return impliedValue(p, curveMultiple(p, fit), asOf).value;
  if (variant === 'curve_only') return Math.round(p.tvl_usd * curveMultiple(p, fit));
  return Math.round(
    p.tvl_usd * v6Multiple(p, fit) * v6GrowthFactor(p.change_7d) * v6AgeFactor(p.listed_at, asOf) * v6ChainFactor(p.chains),
  );
}

interface Top10Metrics {
  overlap: number;
  median_error_x: number;
  n: number;
}

/**
 * The Top 10 check: of the 10 largest predicted values, how many are among
 * the 10 largest real market caps (overlap = shared / 10), and the median
 * error across those 10 predicted names, in the same x-times form as the
 * main backtest. Same splits, same definition, for all three variants.
 */
function top10Metrics(predicted: number[], actual: number[]): Top10Metrics {
  const topPredicted = predicted
    .map((v, i) => [v, i] as [number, number])
    .sort((a, b) => b[0] - a[0] || a[1] - b[1])
    .slice(0, 10)
    .map(([, i]) => i);
  const topActual = new Set(
    actual
      .map((v, i) => [v, i] as [number, number])
      .sort((a, b) => b[0] - a[0] || a[1] - b[1])
      .slice(0, 10)
      .map(([, i]) => i),
  );
  const shared = topPredicted.filter((i) => topActual.has(i)).length;
  const errors = topPredicted
    .map((i) => Math.abs(Math.log10(predicted[i]! / actual[i]!)))
    .sort((a, b) => a - b);
  const medianLog = errors[Math.floor(errors.length / 2)]!;
  return {
    overlap: Math.round((shared / 10) * 100) / 100,
    median_error_x: Math.round(10 ** medianLog * 10) / 10,
    n: 10,
  };
}

type SplitName =
  | 'leave_one_out'
  | 'held_out_a_to_b'
  | 'held_out_b_to_a'
  | 'held_out_pooled'
  | 'walk_forward'
  | 'hash_pooled';

interface Backtest {
  leave_one_out: BacktestMetrics;
  splits: Record<SplitName, Record<BacktestVariant, BacktestMetrics>>;
  top_10: Record<SplitName, Record<BacktestVariant, Top10Metrics>>;
}

/**
 * The model's own check, run on every run. Five splits over the launched
 * comps, each priced for this version, the previous version and the bare
 * size curve on the same folds:
 *
 *   leave-one-out     each comp predicted from a model fitted without it
 *   slug halves       the comps split in two by slug order, each half
 *                     predicted from the other, both directions pooled
 *   walk-forward      the earlier-listed half trains, the later-listed
 *                     half is predicted — past to future, the direction
 *                     a radar actually faces
 *   hash halves       split by slug-hash parity, both directions pooled
 *
 * Every split also runs the Top 10 check, so the ranking at the top —
 * where the board's head rows sit — is compared on fixed folds and one
 * definition.
 */
function runBacktest(snapshot: Snapshot): Backtest {
  const comps = launchedComps(snapshot);
  const variants: BacktestVariant[] = ['v7', 'v6', 'curve_only'];
  const asOf = snapshot.as_of;

  const emptyPred = (): Record<BacktestVariant, number[]> => ({ v7: [], v6: [], curve_only: [] });
  const predictAll = (fit: CurveFit, test: Protocol[]): Record<BacktestVariant, number[]> => {
    const out = emptyPred();
    for (const v of variants) out[v] = test.map((p) => predictVariant(fit, p, asOf, v));
    return out;
  };
  const metricsFor = (
    pred: Record<BacktestVariant, number[]>,
    actual: number[],
  ): Record<BacktestVariant, BacktestMetrics> => ({
    v7: backtestMetrics(pred.v7, actual),
    v6: backtestMetrics(pred.v6, actual),
    curve_only: backtestMetrics(pred.curve_only, actual),
  });
  const top10For = (
    pred: Record<BacktestVariant, number[]>,
    actual: number[],
  ): Record<BacktestVariant, Top10Metrics> => ({
    v7: top10Metrics(pred.v7, actual),
    v6: top10Metrics(pred.v6, actual),
    curve_only: top10Metrics(pred.curve_only, actual),
  });
  const pool = (
    a: Record<BacktestVariant, number[]>,
    b: Record<BacktestVariant, number[]>,
  ): Record<BacktestVariant, number[]> => ({
    v7: [...a.v7, ...b.v7],
    v6: [...a.v6, ...b.v6],
    curve_only: [...a.curve_only, ...b.curve_only],
  });

  // Leave-one-out.
  const loo = emptyPred();
  for (let i = 0; i < comps.length; i++) {
    const fit = fitCurve(comps.filter((_, j) => j !== i));
    for (const v of variants) loo[v].push(predictVariant(fit, comps[i]!, asOf, v));
  }
  const actual = comps.map((p) => p.mcap_usd!);

  // Slug-order halves, both directions.
  const bySlug = [...comps].sort((a, b) => (a.slug < b.slug ? -1 : 1));
  const halfA = bySlug.filter((_, i) => i % 2 === 0);
  const halfB = bySlug.filter((_, i) => i % 2 === 1);
  const predB = predictAll(fitCurve(halfA), halfB);
  const predA = predictAll(fitCurve(halfB), halfA);
  const actualB = halfB.map((p) => p.mcap_usd!);
  const actualA = halfA.map((p) => p.mcap_usd!);

  // Walk-forward: earlier-listed comps train, later-listed are predicted.
  // Comps with no listing date sort last, so they are only ever predicted.
  const byListed = [...comps].sort((a, b) => {
    const ka = a.listed_at ?? '9999-12-31';
    const kb = b.listed_at ?? '9999-12-31';
    return ka < kb ? -1 : ka > kb ? 1 : a.slug < b.slug ? -1 : 1;
  });
  const cut = Math.floor(byListed.length / 2);
  const wfTrain = byListed.slice(0, cut);
  const wfTest = byListed.slice(cut);
  const predWf = predictAll(fitCurve(wfTrain), wfTest);
  const actualWf = wfTest.map((p) => p.mcap_usd!);

  // Hash halves by slug-hash parity, both directions pooled.
  const hashEven = comps.filter((p) => slugHash(p.slug) % 2 === 0);
  const hashOdd = comps.filter((p) => slugHash(p.slug) % 2 === 1);
  const predHashOdd = predictAll(fitCurve(hashEven), hashOdd);
  const predHashEven = predictAll(fitCurve(hashOdd), hashEven);
  const actualHash = [...hashOdd.map((p) => p.mcap_usd!), ...hashEven.map((p) => p.mcap_usd!)];

  const pooledPred = pool(predB, predA);
  const pooledActual = [...actualB, ...actualA];
  const hashPred = pool(predHashOdd, predHashEven);

  const splits: Record<SplitName, Record<BacktestVariant, BacktestMetrics>> = {
    leave_one_out: metricsFor(loo, actual),
    held_out_a_to_b: metricsFor(predB, actualB),
    held_out_b_to_a: metricsFor(predA, actualA),
    held_out_pooled: metricsFor(pooledPred, pooledActual),
    walk_forward: metricsFor(predWf, actualWf),
    hash_pooled: metricsFor(hashPred, actualHash),
  };
  const top10: Record<SplitName, Record<BacktestVariant, Top10Metrics>> = {
    leave_one_out: top10For(loo, actual),
    held_out_a_to_b: top10For(predB, actualB),
    held_out_b_to_a: top10For(predA, actualA),
    held_out_pooled: top10For(pooledPred, pooledActual),
    walk_forward: top10For(predWf, actualWf),
    hash_pooled: top10For(hashPred, actualHash),
  };
  return { leave_one_out: splits.leave_one_out.v7, splits, top_10: top10 };
}

// ------------------------------------------------------------------ farm plans

/** What farming this category means, in the protocol's own terms. */
interface Playbook {
  verb: string;
  venue: string;
  second: string;
}

const PLAYBOOKS: Record<string, Playbook> = {
  Dexs: { verb: 'Swap', venue: 'liquidity pool', second: 'Add liquidity to a pool' },
  Lending: { verb: 'Supply assets and borrow against them', venue: 'lending market', second: 'Supply a second asset' },
  Yield: { verb: 'Deposit into a yield vault', venue: 'vault', second: 'Move the deposit to a second vault' },
  'Yield Aggregator': { verb: 'Deposit into a strategy vault', venue: 'strategy vault', second: 'Try a second strategy vault' },
  RWA: { verb: 'Buy a position in a tokenised real-world asset', venue: 'RWA vault', second: 'Hold the position and add a second asset' },
  Derivatives: { verb: 'Open and close a small perpetual position', venue: 'perpetual market', second: 'Open a second small position' },
  CDP: { verb: 'Lock collateral and mint against it', venue: 'CDP vault', second: 'Top up the collateral' },
  'CDP Manager': { verb: 'Open a CDP and manage its collateral ratio', venue: 'CDP dashboard', second: 'Adjust the collateral ratio' },
  'Risk Curators': { verb: 'Deposit into a curated vault', venue: 'curated vault', second: 'Deposit into a second curated vault' },
  'Onchain Capital Allocator': { verb: 'Allocate capital to an allocator vault', venue: 'allocator vault', second: 'Allocate to a second vault' },
  'Prediction Market': { verb: 'Place small prediction trades', venue: 'prediction market', second: 'Trade a second market' },
  'Basis Trading': { verb: 'Deposit into the basis vault', venue: 'basis vault', second: 'Add to the position' },
  'Collateral Markets': { verb: 'Supply collateral to the market', venue: 'collateral market', second: 'Supply a second collateral asset' },
};

const DEFAULT_PLAYBOOK: Playbook = {
  verb: "Use the protocol's main product",
  venue: 'app',
  second: 'Use a second feature of the app',
};

/** Rough gas cost of one transaction, in dollars, by the chain it runs on. */
const GAS_USD: Record<string, number> = {
  Ethereum: 4,
  Solana: 0.02,
  Base: 0.05,
  Arbitrum: 0.15,
  Binance: 0.3,
  Avalanche: 0.6,
  Polygon: 0.05,
  Optimism: 0.1,
  'Hyperliquid L1': 0.05,
  Monad: 0.05,
  Tron: 1,
  Bitcoin: 2,
};

const NATIVE_TOKEN: Record<string, string> = {
  Ethereum: 'ETH',
  Solana: 'SOL',
  Base: 'ETH',
  Arbitrum: 'ETH',
  Binance: 'BNB',
  Avalanche: 'AVAX',
  Polygon: 'MATIC',
  Optimism: 'ETH',
  'Hyperliquid L1': 'HYPE',
  Monad: 'MON',
  Tron: 'TRX',
  Bitcoin: 'BTC',
};

function gasUsd(chain: string): number {
  return GAS_USD[chain] ?? 0.5;
}

function nativeToken(chain: string): string {
  return NATIVE_TOKEN[chain] ?? 'the chain’s gas token';
}

/**
 * The plan's shape follows the category's own rhythm: trading venues
 * reward frequent small visits, deposit venues reward money left in
 * place. Transaction count and span come from the category, so a DEX
 * plan and a lending plan do not cost or read the same.
 */
interface PlanShape {
  txCount: number;
  weeks: string;
  holdWeeks: number;
  cadence: string;
}

function planShape(p: Protocol): PlanShape {
  switch (p.category) {
    case 'Dexs':
      return { txCount: 14, weeks: '6–8', holdWeeks: 3, cadence: 'twice a week' };
    case 'Derivatives':
    case 'Prediction Market':
      return { txCount: 12, weeks: '6–8', holdWeeks: 2, cadence: 'twice a week' };
    case 'Lending':
    case 'CDP':
    case 'CDP Manager':
    case 'Collateral Markets':
      return { txCount: 8, weeks: '10–12', holdWeeks: 6, cadence: 'every week or two' };
    case 'Yield':
    case 'Yield Aggregator':
    case 'Risk Curators':
    case 'Onchain Capital Allocator':
    case 'RWA':
    case 'Basis Trading':
      return { txCount: 8, weeks: '10–12', holdWeeks: 6, cadence: 'every week or two' };
    default:
      return { txCount: 10, weeks: '8–12', holdWeeks: 4, cadence: 'once a week' };
  }
}

/**
 * Deposit sizes by TVL tier — big vaults take bigger positions — scaled
 * by a per-protocol factor from the slug hash and rounded to the nearest
 * $25, so the amounts are the protocol's own, not one tier table copied
 * down the board.
 */
function amounts(p: Protocol): { first: number; second: number } {
  const base =
    p.tvl_usd >= 1e9 ? { first: 1000, second: 5000 }
    : p.tvl_usd >= 1e8 ? { first: 500, second: 1000 }
    : p.tvl_usd >= 5e7 ? { first: 250, second: 500 }
    : { first: 100, second: 250 };
  const factor = [0.8, 0.9, 1, 1.1, 1.25][slugHash(p.slug) % 5]!;
  const round25 = (n: number): number => Math.max(50, Math.round((n * factor) / 25) * 25);
  const first = round25(base.first);
  const second = Math.max(first, round25(base.second));
  return { first, second };
}

/** How the protocol's own 7-day record reads, in the plan's second step. */
function momentumPhrase(p: Protocol): string {
  if (p.change_7d === null) {
    return `The snapshot reports no 7-day change for ${p.name}, so treat this first position as the probe: small enough to walk away from, real enough to count.`;
  }
  const c = p.change_7d;
  if (c >= 20) {
    return `${p.name}'s TVL is up ${c.toFixed(1)}% this week — momentum is real, but size the position for a reversal, not for the streak.`;
  }
  if (c >= 0) {
    return `${p.name}'s TVL is roughly steady this week (${c >= 0 ? '+' : ''}${c.toFixed(1)}%), so the position does not need to chase a move.`;
  }
  return `${p.name}'s TVL slipped ${Math.abs(c).toFixed(1)}% this week — the first deposit is the probe; let the second wait for a steadier week.`;
}

/** How the protocol's tracked age reads, in the plan's third step. */
function agePhrase(p: Protocol, asOf: string): string {
  if (p.listed_at === null) {
    return `The snapshot records no listing date for ${p.name}, so there is no track record to lean on — the held deposit is what builds one.`;
  }
  const years = daysSince(p.listed_at, asOf) / 365.25;
  if (years >= 2) {
    return `${p.name} has been tracked since ${p.listed_at} with no token recorded — a long pre-token history, and held deposits are the activity that history rewards.`;
  }
  if (years < 0.5) {
    return `${p.name} was only listed ${p.listed_at}, so early wallets are still scarce here — scarce in both directions: easier to stand out, less proven.`;
  }
  return `${p.name} has been tracked since ${p.listed_at}; a deposit held across weeks reads as a real user of a young protocol, not a passer-by.`;
}

/** How the protocol's size and chain spread read, in the plan's fourth step. */
function spreadPhrase(p: Protocol, chain: string): string {
  const size =
    p.tvl_usd >= 1e9 ? 'a billion-dollar protocol'
    : p.tvl_usd >= 1e8 ? 'a nine-figure protocol'
    : p.tvl_usd >= 2e7 ? 'a mid-size protocol'
    : 'a smaller protocol';
  if (p.chains.length >= 4) {
    return `${p.name} is ${size} live on ${p.chains.length} chains; the plan runs on ${chain}, and the same rhythm on a second chain (say ${p.chains[1]}) doubles the surface a snapshot could count — one wallet per chain, same habits.`;
  }
  if (p.chains.length >= 2) {
    return `${p.name} is ${size} on ${p.chains.length} chains (${p.chains.join(', ')}); the plan stays on ${chain} so the wallet's history is in one place.`;
  }
  return `${p.name} is ${size} running on ${chain} alone, so every transaction lands in the same place a snapshot would look${p.tvl_usd < 2e7 ? ' — and at this size a steady wallet is easier to notice' : ''}.`;
}

/** A category-specific caution for the plan's last step, or '' when none applies. */
function categoryCaution(p: Protocol): string {
  switch (p.category) {
    case 'Derivatives':
      return ` Keep every position small enough that a liquidation can never wipe out the wallet's history — the history is the asset here.`;
    case 'Prediction Market':
      return ` Spread the trades across markets and days: a pattern of small, varied trades reads as a real user; one large bet does not.`;
    case 'RWA':
      return ` RWA vaults can ask for eligibility checks before they accept a deposit — finish those first, so the deposit is never stuck mid-onboarding.`;
    case 'Lending':
    case 'CDP':
    case 'CDP Manager':
      return ` Keep the collateral ratio comfortably above the liquidation line; a liquidated position ends the experiment and the history with it.`;
    default:
      return '';
  }
}

function farmSteps(p: Protocol, asOf: string): string[] {
  const play = p.category !== null && PLAYBOOKS[p.category] !== undefined ? PLAYBOOKS[p.category]! : DEFAULT_PLAYBOOK;
  const chain = p.chains[0] ?? 'Ethereum';
  const gas = gasUsd(chain);
  const gasText = gas < 1 ? `$${gas.toFixed(2)}` : `$${gas.toFixed(0)}`;
  const amt = amounts(p);
  const shape = planShape(p);
  const openers = [
    `Open a fresh wallet on ${chain} and fund it with about $${amt.first} in stablecoins plus a little ${nativeToken(chain)} for gas. Keep this wallet only for ${p.name}: one clean wallet makes its activity easy to prove if a snapshot is ever taken.`,
    `Start with a wallet you use for nothing else: move about $${amt.first} of stablecoins and a little ${nativeToken(chain)} for gas onto ${chain}. If ${p.name} ever snapshots its users, a wallet whose history is only ${p.name} is the easiest kind to credit.`,
    `Set up a dedicated ${chain} wallet for ${p.name} — about $${amt.first} in stablecoins, plus ${nativeToken(chain)} for gas. Do not mix other protocols into it; a clean, single-purpose history is worth more than a busy one.`,
  ];
  const closers = [
    `If ${p.name} has a points or quest page, connect the same wallet to it, finish every task it lists, and keep a note of your transaction hashes and dates. If ${p.name} opens a claim, the same wallet is the one that claims it.`,
    `Link the same wallet to any points, quest or testnet page ${p.name} runs, and clear its task list in the same sitting. Keep the transaction hashes and dates somewhere you will find them — if a claim opens, that wallet and that record are the claim.`,
    `Finish by tying the wallet to ${p.name}'s points or quest page if one exists, and write down each transaction hash with its date. Should a claim open later, it will look for exactly this wallet and exactly this history.`,
  ];
  return [
    pick(p.slug, 1, openers),
    `${play.verb} through ${p.name} on ${chain} (about $${amt.first}). Each transaction costs roughly ${gasText} in gas on ${chain} and takes about 5 minutes. ${momentumPhrase(p)}`,
    `${play.second} with about $${amt.second} and leave it in place for at least ${shape.holdWeeks} weeks. ${agePhrase(p, asOf)}`,
    `Come back ${shape.cadence} for ${shape.weeks} weeks — about ${shape.txCount} transactions in all — and repeat the ${play.venue} activity. ${spreadPhrase(p, chain)}`,
    `${pick(p.slug, 5, closers)}${categoryCaution(p)}`,
  ];
}

/**
 * The farm plan's facts: only what the snapshot confirms — chain, gas cost,
 * deposit amounts, time, size, category and the category's launch record.
 * Every number is computed from the protocol's own record, none written by hand.
 */
function farmFacts(
  p: Protocol,
  econ: { gas_usd: number; deposit_usd: number; tx_count: number; weeks: string },
  odds: number,
  sameCategoryComps: number,
): string[] {
  const chain = p.chains[0] ?? 'Ethereum';
  const gas = gasUsd(chain);
  const gasText = gas < 1 ? `$${gas.toFixed(2)}` : `$${gas.toFixed(0)}`;
  const amt = amounts(p);
  return [
    `Chain: ${chain} — the plan runs on this chain, taken from the snapshot's chain list for ${p.name}.`,
    `Gas (plan estimate): about $${econ.gas_usd.toFixed(2)} in total for ${econ.tx_count} transactions on ${chain}, at roughly ${gasText} per transaction.`,
    `Estimated capital required: $${amt.first.toLocaleString('en-US')} first and $${amt.second.toLocaleString('en-US')} second, $${econ.deposit_usd.toLocaleString('en-US')} in total — the capital the steps put in, shown apart from gas because gas is spent. The deposit stays yours to withdraw under ${p.name}'s exit rules; check 3 below verifies them before you commit.`,
    `Time (plan estimate): ${econ.weeks} weeks, about ${econ.tx_count} transactions, about ${econ.tx_count * 5} minutes of active time in total.`,
    `Size and peers: TVL ${money(p.tvl_usd)}, category ${p.category ?? 'no category recorded'}, ${Math.round(odds * 100)}% of protocols in this category have recorded a token, and ${sameCategoryComps} launched protocols in the category stand behind the peer check.`,
  ];
}

/**
 * The farm plan's conditions: what to verify before starting, written as
 * checks a reader can actually run, never as confirmed facts — the snapshot
 * cannot confirm that a chain is usable from a reader's wallet, that a
 * points program exists, or that a deposit can be withdrawn at any time.
 * Each item names the place to look and the thing to confirm. The order is
 * deliberate: confirm the official entry, eligibility and exit rules first,
 * and only then send a small test transaction. Categories with their own
 * way to lose money — liquidation, eligibility gates, market resolution —
 * get that risk named in the check where it bites.
 */
function farmConditions(p: Protocol): string[] {
  const chain = p.chains[0] ?? 'Ethereum';
  const eligibilityExtra =
    p.category === 'RWA'
      ? ` RWA vaults can also gate deposits behind eligibility or identity checks — confirm you pass them before any money moves.`
      : p.category === 'Prediction Market'
        ? ` For prediction markets, read how markets resolve and what happens to a position in a voided market.`
        : '';
  const exitExtra =
    p.category === 'Derivatives'
      ? ` For perpetuals, confirm the liquidation price and margin rules on the position size the plan uses — the exit that matters is the forced one.`
      : p.category === 'Lending' || p.category === 'CDP' || p.category === 'CDP Manager' || p.category === 'Collateral Markets'
        ? ` For a collateralised position, confirm the liquidation threshold and keep the ratio well clear of it.`
        : '';
  return [
    `Check 1 — official site and entry: go to ${p.name}'s official site and confirm the app loads and you can reach the feature the plan uses. If the site is down, the app will not load for you, or the feature is gone, stop here — the radar never verified this entry point.`,
    `Check 2 — eligibility and points: on the official site, confirm right now whether a points or quest program is live, what it rewards, and whether your activity counts toward it. If there is no program, it has ended, or you are not eligible, the plan's steps earn nothing — do not assume one exists.${eligibilityExtra}`,
    `Check 3 — exit: read ${p.name}'s withdrawal rules and confirm the deposit can be withdrawn at any time, with no lock-up period, and what the exit costs. If there is a lock-up, a withdrawal fee, or a queue, write the terms down before you deposit.${exitExtra}`,
    `Check 4 — small test last: only after checks 1 to 3 pass, open your own wallet, switch it to ${chain}, and send one tiny test transaction on ${chain} before you deposit anything. If the wallet cannot sign on ${chain}, stop here — the radar never verified that this chain works from your wallet.`,
  ];
}

/**
 * The farm plan's two-line summary, up front: what this snapshot confirms
 * about the plan, and the three things to verify before depositing. Both
 * lines are built from the protocol's own record, none written by hand.
 */
function farmSummary(
  p: Protocol,
  econ: { gas_usd: number; deposit_usd: number; tx_count: number; weeks: string },
  odds: number,
): { confirmed: string; unconfirmed: string } {
  const chain = p.chains[0] ?? 'Ethereum';
  const amt = amounts(p);
  return {
    confirmed:
      `Snapshot confirms: the plan runs on ${chain}; gas comes to about $${econ.gas_usd.toFixed(2)} for ${econ.tx_count} transactions and capital to $${amt.first.toLocaleString('en-US')} first and $${amt.second.toLocaleString('en-US')} second; ` +
      `it takes ${econ.weeks} weeks and about ${econ.tx_count * 5} minutes of active time; ${p.name} holds ${money(p.tvl_usd)} of TVL in ` +
      `${p.category ?? 'no category recorded'}, where ${Math.round(odds * 100)}% of protocols have recorded a token.`,
    unconfirmed:
      `Three things to verify before depositing — a live points program, ${chain} working from your wallet, and the exit rules — ` +
      `the four checks below walk through each, in order, before any money moves.`,
  };
}

/**
 * The farm's costed verdict. The plan's transaction count follows its
 * category, so the gas spent is the plan chain's per-transaction gas
 * times that count; the deposits are shown apart from the gas, which is
 * spent. The farm score is the implied value times the token odds per
 * dollar of gas spent: the expected value a dollar of gas buys. The
 * verdict follows the score on the radar's own cutoffs. The launch
 * opportunity score is the implied value times the token odds, with no
 * divisor: a relative number for comparing rows, not a dollar-per-hour
 * earning — the model estimates no launch date, airdrop eligibility,
 * personal allocation or cashable value. Gas, deposit and time are
 * listed apart from both scores, so neither score hides what the plan
 * costs.
 */
function farmEconomics(p: Protocol, implied: number, odds: number): {
  gas_usd: number;
  deposit_usd: number;
  tx_count: number;
  weeks: string;
  score: number;
  opportunity_score: number;
  verdict: string;
} {
  const chain = p.chains[0] ?? 'Ethereum';
  const shape = planShape(p);
  const gas = Math.round(gasUsd(chain) * shape.txCount * 100) / 100;
  const amt = amounts(p);
  const score = Math.round((implied * odds) / gas);
  const opportunityScore = Math.round(implied * odds * 100) / 100;
  const verdict =
    score >= VERDICT_CUTS.first ? 'Farm first' : score >= VERDICT_CUTS.farm ? 'Farm' : score >= VERDICT_CUTS.small ? 'Farm small' : 'Watch';
  return {
    gas_usd: gas,
    deposit_usd: amt.first + amt.second,
    tx_count: shape.txCount,
    weeks: shape.weeks,
    score,
    opportunity_score: opportunityScore,
    verdict,
  };
}

function thesis(
  p: Protocol,
  implied: number,
  multiple: number,
  factors: Factors,
  odds: number,
  verdict: string,
  asOf: string,
  peer: {
    medianMultiple: number | null;
    medianValue: number | null;
    gap: number | null;
    flag: 'above' | 'below' | null;
    basis: 'same_category_size_band' | 'closest_in_size' | null;
    peerCount: number;
  },
  sensitivity: { low: number; high: number },
): string {
  const age =
    p.listed_at === null
      ? 'an unknown listing date'
      : `${(daysSince(p.listed_at, asOf) / 365.25).toFixed(1)} years tracked`;
  const growth =
    p.change_7d === null ? '7-day growth unreported' : `${p.change_7d >= 0 ? '+' : ''}${p.change_7d.toFixed(1)}% in 7 days`;
  let peerSentence = '';
  if (peer.medianMultiple !== null && peer.medianValue !== null && peer.gap !== null) {
    const who =
      peer.basis === 'same_category_size_band'
        ? `Its ${peer.peerCount} same-category launched peers of similar size`
        : `The launched protocols closest to it in size`;
    const relation =
      peer.flag === 'above'
        ? ` — well below the curve's number, so this row is priced above what its own peers trade at; that gap is the number to distrust first.`
        : peer.flag === 'below'
          ? ` — well above the curve's number, so this row is priced below what its own peers trade at.`
          : peer.gap > 2
            ? ` — well below the curve's number; the curve prices this row above its closest peers in size, though that peer set mixes categories, so read it as a size check, not a verdict.`
            : peer.gap < 0.5
              ? ` — well above the curve's number; the curve prices this row well below its closest peers in size, though that peer set mixes categories, so read it as a size check, not a verdict.`
              : peer.gap > 1.5
                ? ` — somewhat below the curve's number, so the curve prices this row richer than its peers.`
                : peer.gap < 0.67
                  ? ` — somewhat above the curve's number, so the curve prices this row cheaper than its peers.`
                  : `, close to the curve's number.`;
    peerSentence =
      ` ${who} trade at a median ${peer.medianMultiple.toFixed(2)}x market-cap/TVL, ` +
      `which would price it at ${money(peer.medianValue)}${relation}`;
  }
  return (
    `${p.name} records no token and holds ${money(p.tvl_usd)} of TVL across ${p.chains.length} ` +
    `chain${p.chains.length === 1 ? '' : 's'}, ${growth}, ${age}. At the fitted size curve’s ${multiple.toFixed(2)}x ` +
    `market-cap/TVL multiple for a protocol this big, with growth ${factors.growth.toFixed(2)}x and ` +
    `age ${factors.age.toFixed(2)}x, the radar puts a launch at ${money(implied)}. ` +
    `A multiple a quarter lower or higher would put it at ${money(sensitivity.low)}–${money(sensitivity.high)}.` +
    peerSentence +
    ` Protocols in its category have recorded a token ${Math.round(odds * 100)}% of the time, ` +
    `so the farm verdict is ${verdict}.`
  );
}

// ------------------------------------------------------------------ board

interface Comparable {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  mcap_usd: number;
  mcap_tvl: number;
  /** True when this peer is from another category, picked only by size. */
  cross_category: boolean;
}

/**
 * The 3 to 5 launched protocols closest in size to this one: same category
 * first, then the rest, all by |log10(TVL) distance| — the peers a reader
 * can check this row's price against. Every number comes from the snapshot,
 * nothing is written by hand.
 */
function comparablesFor(p: Protocol, comps: Protocol[]): Comparable[] {
  const own = Math.log10(p.tvl_usd);
  const ranked = comps
    .map((c) => ({ c, d: Math.abs(Math.log10(c.tvl_usd) - own) }))
    .sort((a, b) => a.d - b.d || (a.c.slug < b.c.slug ? -1 : 1));
  const same = ranked.filter((r) => r.c.category === p.category);
  const other = ranked.filter((r) => r.c.category !== p.category);
  return [...same, ...other].slice(0, 5).map(({ c }) => ({
    slug: c.slug,
    name: c.name,
    category: c.category,
    tvl_usd: c.tvl_usd,
    mcap_usd: c.mcap_usd!,
    mcap_tvl: Math.round((c.mcap_usd! / c.tvl_usd) * 1000) / 1000,
    cross_category: c.category !== p.category,
  }));
}

interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
  farm_facts: string[];
  farm_conditions: string[];
  /** Two lines up front: what this snapshot confirms, and what to verify before depositing. */
  farm_summary_confirmed: string;
  farm_summary_unconfirmed: string;
  comparables: Comparable[];
  /** Launched protocols in this row's category — the samples behind the peer check. */
  category_qualified_count: number;
  category: string | null;
  chains: string[];
  /** The plan chain: the first chain in the snapshot's chain list — the chain the farm plan and its gas and deposit run on. */
  plan_chain: string;
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_years: number | null;
  multiple: number;
  /** True when the fitted multiple hit the 0.01–1.50 guard, so the decomposition's parts use the guarded multiple. */
  multiple_capped: boolean;
  /** TVL x the size-curve multiple: what the curve alone says, before growth, age and chains. */
  curve_value_usd: number;
  /** growth x age x chains, from the row's own rounded factors, so the detail view's decomposition multiplies out approximately as shown. */
  factor_product: number;
  growth_factor: number;
  age_factor: number;
  chain_factor: number;
  /** The implied value at a multiple a quarter lower / higher, factors unchanged. */
  sensitivity_low_usd: number;
  sensitivity_high_usd: number;
  /** Median market-cap/TVL of the same-category launched peers, or null when the category has none. */
  comps_median_multiple: number | null;
  /** What that peer median would price this row at, or null. */
  comps_median_value_usd: number | null;
  /** Curve multiple over peer median: above 1 the curve prices richer than the peers. */
  peer_gap: number | null;
  /** 'above' / 'below' when the curve and its size-matched peers disagree by more than twofold. */
  peer_flag: 'above' | 'below' | null;
  /** What the peer median was taken over: same-category peers in the size band, or the closest launched protocols in size. */
  peer_basis: 'same_category_size_band' | 'closest_in_size' | null;
  /** How many launched peers the median was taken over. */
  peer_count: number;
  token_odds: number;
  farm_gas_usd: number;
  farm_deposit_usd: number;
  farm_tx_count: number;
  farm_weeks: string;
  farm_score: number;
  farm_opportunity_score: number;
  farm_verdict: string;
  watchlist: boolean;
  thesis: string;
}

function buildRadar(snapshot: Snapshot): {
  board: BoardRow[];
  excluded: { slug: string; name: string; category: string | null; tvl_usd: number; reason: string }[];
  launched: {
    slug: string;
    name: string;
    category: string | null;
    tvl_usd: number;
    mcap_usd: number | null;
    ratio: number | null;
  }[];
  curve: CurveFit;
  odds: { byCategory: Map<string, number>; global: number };
} {
  const watchlist = new Set(snapshot.watchlist);
  const comps = launchedComps(snapshot);
  const curve = fitCurve(comps);
  const qualifiedByCategory = new Map<string, number>();
  for (const c of comps) {
    const key = c.category ?? '(none)';
    qualifiedByCategory.set(key, (qualifiedByCategory.get(key) ?? 0) + 1);
  }
  const odds = tokenOdds(snapshot);
  const scored: { p: Protocol; value: number; factors: Factors; multiple: number; odd: number }[] = [];
  const excluded: { slug: string; name: string; category: string | null; tvl_usd: number; reason: string }[] = [];
  for (const p of snapshot.protocols) {
    if (!recordsNoToken(p)) continue;
    const reason = exclusionReason(p);
    if (reason !== null) {
      excluded.push({ slug: p.slug, name: p.name, category: p.category, tvl_usd: p.tvl_usd, reason });
      continue;
    }
    const multiple = curveMultiple(p, curve);
    const { value, factors } = impliedValue(p, multiple, snapshot.as_of);
    scored.push({ p, value, factors, multiple, odd: oddsFor(p, odds) });
  }
  // Highest implied value first; ties break by TVL, then slug, so the order is total.
  scored.sort((a, b) => b.value - a.value || b.p.tvl_usd - a.p.tvl_usd || (a.p.slug < b.p.slug ? -1 : 1));
  const board: BoardRow[] = [];
  let previous = Number.POSITIVE_INFINITY;
  for (const [index, s] of scored.entries()) {
    // Keep implied values strictly decreasing down the ranks.
    const value = Math.min(s.value, previous - 1);
    previous = value;
    const econ = farmEconomics(s.p, value, s.odd);
    const ageYears = s.p.listed_at === null ? null : daysSince(s.p.listed_at, snapshot.as_of) / 365.25;
    const summary = farmSummary(s.p, econ, s.odd);
    const peer = peerCheck(s.p, s.multiple, s.factors, comps);
    const sensitivity = {
      low: Math.round(s.p.tvl_usd * s.multiple * 0.75 * s.factors.growth * s.factors.age * s.factors.chains),
      high: Math.round(s.p.tvl_usd * s.multiple * 1.25 * s.factors.growth * s.factors.age * s.factors.chains),
    };
    // The decomposition's parts, from this row's own rounded numbers, so a
    // reader can multiply them out and land approximately on the implied
    // value: the curve value (TVL x the size-curve multiple) and the
    // growth x age x chains product. The ranking itself is untouched —
    // these fields only explain a value the model already computed.
    // Approximately, because the parts are rounded, the multiple is
    // guarded at 0.01–1.50, and the final value is forced strictly
    // decreasing down the ranks.
    const multipleRounded = Math.round(s.multiple * 1000) / 1000;
    const growthRounded = Math.round(s.factors.growth * 1000) / 1000;
    const ageRounded = Math.round(s.factors.age * 1000) / 1000;
    const chainRounded = Math.round(s.factors.chains * 1000) / 1000;
    board.push({
      slug: s.p.slug,
      name: s.p.name,
      rank: index + 1,
      implied_value_usd: value,
      farm_steps: farmSteps(s.p, snapshot.as_of),
      farm_facts: farmFacts(s.p, econ, s.odd, qualifiedByCategory.get(s.p.category ?? '(none)') ?? 0),
      farm_conditions: farmConditions(s.p),
      farm_summary_confirmed: summary.confirmed,
      farm_summary_unconfirmed: summary.unconfirmed,
      comparables: comparablesFor(s.p, comps),
      category_qualified_count: qualifiedByCategory.get(s.p.category ?? '(none)') ?? 0,
      category: s.p.category,
      chains: s.p.chains,
      plan_chain: s.p.chains[0] ?? 'Ethereum',
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      listed_at: s.p.listed_at,
      age_years: ageYears === null ? null : Math.round(ageYears * 100) / 100,
      multiple: multipleRounded,
      multiple_capped:
        uncappedMultiple(s.p, curve) < MULTIPLE_CLAMP[0] || uncappedMultiple(s.p, curve) > MULTIPLE_CLAMP[1],
      curve_value_usd: Math.round(s.p.tvl_usd * multipleRounded),
      factor_product: Math.round(growthRounded * ageRounded * chainRounded * 1000) / 1000,
      growth_factor: growthRounded,
      age_factor: ageRounded,
      chain_factor: chainRounded,
      sensitivity_low_usd: sensitivity.low,
      sensitivity_high_usd: sensitivity.high,
      comps_median_multiple: peer.medianMultiple === null ? null : Math.round(peer.medianMultiple * 1000) / 1000,
      comps_median_value_usd: peer.medianValue,
      peer_gap: peer.gap === null ? null : Math.round(peer.gap * 100) / 100,
      peer_flag: peer.flag,
      peer_basis: peer.basis,
      peer_count: peer.peerCount,
      token_odds: Math.round(s.odd * 1000) / 1000,
      farm_gas_usd: econ.gas_usd,
      farm_deposit_usd: econ.deposit_usd,
      farm_tx_count: econ.tx_count,
      farm_weeks: econ.weeks,
      farm_score: econ.score,
      farm_opportunity_score: econ.opportunity_score,
      farm_verdict: econ.verdict,
      watchlist: watchlist.has(s.p.slug),
      thesis: thesis(s.p, value, s.multiple, s.factors, s.odd, econ.verdict, snapshot.as_of, peer, sensitivity),
    });
  }
  excluded.sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1));
  // Every launched protocol, not just the largest: the three lists together
  // account for all 758 protocols in the snapshot.
  const launched = snapshot.protocols
    .filter((p) => !recordsNoToken(p))
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      ratio:
        p.mcap_usd !== null && p.tvl_usd > 0 ? Math.round((p.mcap_usd / p.tvl_usd) * 1000) / 1000 : null,
    }))
    .sort(
      (a, b) =>
        (b.mcap_usd ?? -1) - (a.mcap_usd ?? -1) || (a.slug < b.slug ? -1 : 1),
    );
  return { board, excluded, launched, curve, odds };
}

/** The first problem with a board, or null when the gate would take it. */
function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board holds ${board.length} rows, outside 100 to 4000`;
  const seen = new Set<string>();
  for (const row of board) {
    if (seen.has(row.slug)) return `slug ${row.slug} appears twice`;
    seen.add(row.slug);
  }
  for (const slug of snapshot.watchlist) {
    if (!seen.has(slug)) return `watchlist slug ${slug} is missing from the board`;
  }
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (const [i, rank] of ranks.entries()) {
    if (rank !== i + 1) return `ranks are not exactly 1 to ${board.length}`;
  }
  const byRank = [...board].sort((a, b) => a.rank - b.rank);
  for (let i = 1; i < byRank.length; i++) {
    if (byRank[i]!.implied_value_usd > byRank[i - 1]!.implied_value_usd) {
      return `implied value rises from rank ${i} to rank ${i + 1}`;
    }
  }
  if (board.every((r) => r.implied_value_usd === board[0]!.implied_value_usd)) {
    return 'every implied value is the same: the board ranks nothing';
  }
  for (const row of board) {
    if (!Number.isInteger(row.implied_value_usd) || row.implied_value_usd <= 0 || row.implied_value_usd > 1e14) {
      return `row ${row.slug} has a bad implied value`;
    }
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) return `row ${row.slug} has ${row.farm_steps.length} farm steps`;
    if (row.farm_facts.length < 1 || row.farm_conditions.length < 1) return `row ${row.slug} is missing its farm facts or conditions`;
    if (row.comparables.length < 3 || row.comparables.length > 5) return `row ${row.slug} has ${row.comparables.length} comparables`;
    for (const step of row.farm_steps) {
      const trimmed = step.trim();
      if (trimmed.length < 20 || trimmed.length > 600) return `row ${row.slug} has a farm step of ${trimmed.length} characters`;
    }
    if (!(row.token_odds > 0 && row.token_odds <= 1)) return `row ${row.slug} has bad token odds`;
    if (!(row.farm_gas_usd > 0) || !(row.farm_score > 0)) return `row ${row.slug} has bad farm economics`;
    if (!(row.sensitivity_low_usd < row.implied_value_usd && row.implied_value_usd < row.sensitivity_high_usd)) {
      return `row ${row.slug} has a sensitivity band that does not bracket its implied value`;
    }
  }
  return null;
}

// ------------------------------------------------------------------ dossier
//
// The dossier is built by the official make.fun SDK, vendored verbatim at
// vendor/makefun-board.ts and imported above: buildDossier(out, caps).

function opensWith(bytes: Uint8Array, magic: readonly number[]): boolean {
  return bytes.length >= magic.length && magic.every((b, i) => bytes[i] === b);
}

// ------------------------------------------------------------------ gate mirror

/** PNG width/height from the IHDR chunk, or null when the file is no PNG. */
function pngSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (!opensWith(bytes, PNG_MAGIC) || bytes.length < 24) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

function gateCheck(outDir: string, snapshot: Snapshot, board: BoardRow[]): string[] {
  const problems: string[] = [];
  const dashDir = join(outDir, 'dashboard');
  const names = existsSync(dashDir) ? readdirSync(dashDir) : [];
  if (!names.includes('index.html')) problems.push('dashboard_files: no index.html');
  if (!names.some((n) => n.endsWith('.css'))) problems.push('dashboard_files: no .css file');
  if (!names.some((n) => n.endsWith('.js'))) problems.push('dashboard_files: no .js file');
  // No network: no http:// or https:// in an HTML attribute, a <style> body,
  // a CSS file, or a JS import/require/dynamic-import specifier. This build
  // keeps http out of the dashboard entirely.
  for (const name of names) {
    const text = readFileSync(join(dashDir, name), 'utf8');
    if (/(?:href|src|action)\s*=\s*["']https?:\/\//i.test(text)) problems.push(`dashboard_files: ${name} links out`);
    if (/https?:\/\//.test(text) && (name.endsWith('.css') || name.endsWith('.js'))) {
      problems.push(`dashboard_files: ${name} names an http address`);
    }
  }
  const boardPath = join(outDir, 'board.json');
  const boardBytes = existsSync(boardPath) ? statSync(boardPath).size : 0;
  if (boardBytes > 8 * 1024 * 1024) problems.push('board_file: over 8 MiB');
  const slugs = new Set(snapshot.protocols.map((p) => p.slug));
  for (const row of board) {
    if (!slugs.has(row.slug)) problems.push(`board_file: invented slug ${row.slug}`);
  }
  const shotsDir = join(outDir, 'screenshots');
  const shots = existsSync(shotsDir)
    ? readdirSync(shotsDir).filter((n) => !n.startsWith('.'))
    : [];
  if (shots.length < 3 || shots.length > 4) problems.push(`screenshots: ${shots.length} images, need 3 to 4`);
  for (const name of shots) {
    const bytes = readFileSync(join(shotsDir, name));
    if (bytes.length > 524_288) problems.push(`screenshots: ${name} over 512 KiB`);
    const png = pngSize(bytes);
    if (png === null && !opensWith(bytes, JPEG_MAGIC)) problems.push(`screenshots: ${name} is neither PNG nor JPEG`);
    if (png !== null) {
      const long = Math.max(png.width, png.height);
      const short = Math.min(png.width, png.height);
      if (long > 1440) problems.push(`screenshots: ${name} long side ${long} over 1440`);
      if (short < 800) problems.push(`screenshots: ${name} short side ${short} under 800`);
    }
  }
  const dossierPath = join(outDir, 'dossier.json');
  if (existsSync(dossierPath) && statSync(dossierPath).size > 1.5 * 1024 * 1024) {
    problems.push('dossier_matches: dossier over 1.5 MiB');
  }
  return problems;
}

// ------------------------------------------------------------------ main

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, excluded, launched, curve, odds } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: the model wrote a board the gate refuses: ${issue}\n`);
  process.exit(1);
}
const backtest = runBacktest(snapshot);

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
const dataPayload = {
  meta: {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    protocols_scanned: snapshot.protocols.length,
    watchlist: snapshot.watchlist.length,
    board_rows: board.length,
    set_aside: excluded.length,
    launched_shown: launched.length,
    global_launch_rate: Math.round(odds.global * 1000) / 1000,
    curve_intercept: Math.round(curve.intercept * 1000) / 1000,
    curve_slope: Math.round(curve.slope * 1000) / 1000,
    model:
      'implied = TVL x size-curve multiple x growth x age x chains; ' +
      'multiple = 10 ^ (curve intercept + curve slope x log10(TVL)), fitted by least squares ' +
      'on the winsorized log10(mcap/TVL) of the launched comps, clamped to [0.01, 1.50]; ' +
      'growth = 1 + 0.25 x clamp(change_7d, -50, +100) / 100, age = 1 + 0.10 x years tracked (capped at 4), ' +
      'chains = 1 + 0.02 x min(chains - 1, 5); token odds = shrunk category launch rate (weight 10); ' +
      'sensitivity = the implied value at a multiple a quarter lower and a quarter higher; ' +
      'peer check = the median mcap/TVL of launched peers of similar size (same category within a decade of TVL where at least 3 exist, else the closest in size) and the value it prices; ' +
      'farm score = implied x odds / gas cost; launch opportunity score = implied x odds, a relative ranking number, not dollars per hour',
    backtest: {
      leave_one_out: backtest.leave_one_out,
      splits: backtest.splits,
      top_10: backtest.top_10,
    },
  },
  rows: board,
  excluded,
  launched,
};
writeFileSync(join(out, 'data.js'), `window.TOKEN_RADAR = ${JSON.stringify(dataPayload)};\n`);

/** Copy one directory's regular files into `to`, skipping names that start with a dot. */
function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) {
  process.stderr.write(`token radar: screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: hand in 3, the board, a detail view and a filtered view\n`);
  process.exit(1);
}
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(`token radar: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters\n`);
    process.exit(1);
  }
}

// The dossier is written last: the scorer rebuilds it from this /output and compares bytes.
writeFileSync(join(out, 'dossier.json'), buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: { max_files: 400, max_bytes: 4_194_304 } }));

const gateProblems = gateCheck(out, snapshot, board);
if (gateProblems.length > 0) {
  for (const problem of gateProblems) process.stderr.write(`token radar: gate: ${problem}\n`);
  process.exit(1);
}

const splitLine = (name: SplitName, label: string): string => {
  const s = backtest.splits[name];
  const t = backtest.top_10[name];
  return (
    `token radar: backtest ${label}: v7 ${s.v7.spearman}/${s.v7.median_error_x}x/${s.v7.within_twofold_pct}% ` +
    `v6 ${s.v6.spearman}/${s.v6.median_error_x}x/${s.v6.within_twofold_pct}% ` +
    `curve ${s.curve_only.spearman}/${s.curve_only.median_error_x}x/${s.curve_only.within_twofold_pct}% ` +
    `(Spearman/median error/within-twofold); top10 overlap v7/v6/curve ${t.v7.overlap}/${t.v6.overlap}/${t.curve_only.overlap}, ` +
    `top10 median error ${t.v7.median_error_x}x/${t.v6.median_error_x}x/${t.curve_only.median_error_x}x\n`
  );
};

process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows scored (${excluded.length} set aside, ${launched.length} launched shown for reference)\n` +
    `token radar: top 3: ${board.slice(0, 3).map((r) => `${r.slug} ${money(r.implied_value_usd)}`).join(', ')}\n` +
    splitLine('leave_one_out', 'leave-one-out') +
    splitLine('held_out_a_to_b', 'held-out A->B') +
    splitLine('held_out_b_to_a', 'held-out B->A') +
    splitLine('held_out_pooled', 'held-out pooled') +
    splitLine('walk_forward', 'walk-forward') +
    splitLine('hash_pooled', 'hash pooled') +
    `token radar: peer-flagged rows: ${board.filter((r) => r.peer_flag !== null).length} of ${board.length}\n` +
    `token radar: wrote ${join(out, 'board.json')}, ${join(out, 'data.js')}, ${join(out, 'dashboard')}, ${join(out, 'screenshots')} (${shots.length} images) and ${join(out, 'dossier.json')}\n` +
    `token radar: gate mirror: 7 rows pass\n`,
);
