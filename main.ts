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
//              tilt the whole curve. One fitted correction sits on top of
//              the line: a category residual. For each category with at
//              least four launched comps, the mean of its comps' residuals
//              from the line, shrunk toward zero by n/(n+10), so a category
//              whose tokens trade above the curve for their size prices a
//              little higher and one below it a little lower. Categories
//              with fewer than four comps get no adjustment: their record
//              is too thin to move a price. A $5M protocol prices near
//              0.55x its TVL, a $13.8B one near 0.02x. The multiple is
//              clamped to [0.01, 1.50] as a guard that never binds on this
//              snapshot. It answers "what do tokens of protocols this big,
//              in a category like this, trade at, per dollar of TVL?"
//              Each row also carries the bare curve multiple (no category
//              residual) and the value it gives on its own, so the detail
//              view can show the price as a sum of its parts: curve value,
//              then the category adjustment, then growth x age x chains.
//   growth     1 + 0.125 x clamp(change_7d, -50, +100) / 100: a protocol
//              growing 20% in a week scores 1.025 and one shrinking 20%
//              scores 0.975; unknown growth scores 1. The weight is the
//              one that tested best on the leave-one-out grid (0, 0.125,
//              0.25, 0.375, 0.5), not a round number picked by hand: a
//              heavier growth term scrambles the ranking.
//   age        1 + 0.10 x log-years tracked, where log-years is
//              log1p(years)/log1p(4) x 4 for years tracked capped at 4:
//              a protocol that ran for years with no token recorded
//              carries more pent-up launch value than one tracked for a
//              month, but the first year without a token says more than
//              the fourth. Unknown listing date scores 1.
//   chains     1 + 0.01 x min(chains - 1, 5): a protocol live on more chains
//              has more surface to farm. The weight is the one that tested
//              best on the same grid (0, 0.01, 0.02, 0.04).
//
// A category multiple was tried first and dropped: fitted category multiples
// rank no better than the size curve and predict worse — the category effect
// is mostly the size effect in disguise, since categories differ in how big
// their protocols are. The curve is the pricing model; categories still
// matter for the token odds and the farm plans, where the peers' record is
// the evidence, and now for the small shrunk residual above, which is a
// correction to the curve, not a replacement for it.
//
// Token odds: the chance a protocol like this one ever records a token, from
// the peers' record — the share of protocols in its category that already
// record one, shrunk toward the snapshot-wide 54.9% with a weight of 10, so
// a category of one does not claim 0% or 100%. Lending sits near 76%,
// Risk Curators near 21%. The odds are a description of the category's
// record, not a prediction about any one protocol.
//
// Farm economics: each plan is about 10 transactions across 8 to 12 weeks,
// so the total gas cost is the chain's per-transaction gas times 10, and the
// deposits are the plan's first and second amounts (shown apart from the
// gas, which is spent; the deposit is only the plan's estimated capital —
// whether it comes back depends on the exit rules, which the snapshot
// cannot confirm). The farm score is
// implied value x token odds / gas cost: expected value per dollar of gas.
// The verdict follows the score: 10M and up "Farm first", 1M and up "Farm",
// 100K and up "Farm small", below that "Watch". The cutoffs are the radar's
// own rule, stated on the page; the score is what ranks the verdicts.
//
// Backtest, run by this program on every run and printed on the page: the
// model is fitted and tested against the 128 launched protocols in this
// snapshot that report a positive market cap. Leave-one-out (each protocol
// predicted with a curve fitted without it): Spearman 0.415, median error
// 3.6x, 32% within twofold of the real cap. Held out twice (the comps split
// in two by slug order, each half predicted from a curve fitted on the
// other): 0.460 / 3.9x / 31% and 0.407 / 3.3x / 31%. The same four splits
// also carry a Top 10 check (how many of the 10 largest predicted values are
// among the 10 largest real caps, and the median error across those 10 names),
// run for this version, the previous version and the bare size curve, so the
// ranking at the top is compared on fixed splits and one definition. These
// numbers test ranking and pricing on launched protocols only: they cannot
// prove the radar finds, ahead of time, a protocol that will launch later.
// The plain median
// multiple the first version used scores 0.37 / 5.2x / 20% on the same
// leave-one-out test, and the shrinkage-weighted category multiple it
// replaced scores 0.41 / 4.2x / 26%. The previous version of this radar
// (the bare winsorized curve with heavier factors) scored 0.414 / 3.68x /
// 29.7% leave-one-out and 0.437 / 3.56x / 29.7% held out pooled, on the same
// test. The pooled held-out numbers improved on the previous version, but
// not every split did: on the A-to-B half the median error got worse
// (3.85x against 3.71x before), and two further splits slipped too —
// walk-forward Spearman 0.330 against 0.338, and the hash split's pooled
// Spearman 0.005 below the previous version. Terms were kept because the
// pooled held-out numbers improved, not because every split passed. A
// median shift of the line and a fuller category multiple were tried too,
// and dropped because they did not hold up on the held-out halves.
// The range a reader should keep in mind: the median error is 3.6x, so
// half the launched protocols land within 3.6x of the prediction either
// way — an implied value is an order of magnitude, not a price, and the
// detail view says so next to the number.
//
// A board row's farm plan is generated from the protocol's own category,
// primary chain and TVL tier, with concrete amounts, gas costs and weeks —
// never a slogan. The dashboard keeps three lists apart: the ranked board
// (pre-token, eligible), the set-aside pre-token protocols the exclusion
// rule drops (CEXs, bridges, liquid staking, wrapped or versioned names,
// with the reason each was set aside), and the already-launched protocols,
// every one of the 416, shown only as reference — so the three lists
// together account for all 758 protocols in the snapshot. Language
// throughout is "records no token", never "has none": the snapshot is
// DefiLlama's record, not proof.
//
// Determinism: nothing here reads the clock, the network or a random source.
// Two runs on the same snapshot write the same bytes.
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json

import {
  copyFileSync,
  existsSync,
  lstatSync,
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
const GROWTH_WEIGHT = 0.125; // leave-one-out grid: 0, 0.125, 0.25, 0.375, 0.5
const AGE_WEIGHT = 0.1;
const AGE_CAP_YEARS = 4;
const CHAIN_WEIGHT = 0.01; // leave-one-out grid: 0, 0.01, 0.02, 0.04
const CHAIN_CAP = 5;
const CAT_SHRINK_WEIGHT = 10; // category residual pulled toward zero by n/(n+10)
const CAT_MIN_COMPS = 4; // a category needs this many launched comps to adjust a price
const ODDS_SHRINK_WEIGHT = 10; // token odds pulled toward the global launch rate
const FARM_TX_COUNT = 10; // transactions in a farm plan, over 8 to 12 weeks
const VERDICT_CUTS = { first: 10_000_000, farm: 1_000_000, small: 100_000 };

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

/** Why a pre-token protocol is set aside, or null when it is board-eligible. */
function exclusionReason(p: Protocol): string | null {
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return `category ${p.category}`;
  if (VERSION_TAIL.test(p.name)) return 'versioned name (V2 / 2.0)';
  if (WRAPPED_WORD.test(p.name)) return 'wrapped or staked product';
  if (EXCHANGE_NAMES.some((e) => p.name === e || p.name.startsWith(`${e} `) || p.name.startsWith(`${e}-`))) {
    return 'exchange product';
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
  // Log-scaled years: the first year with no token recorded says more than
  // the fourth. Scaled back to 0..4 so the weight keeps its meaning.
  const logYears = (Math.log1p(years) / Math.log1p(AGE_CAP_YEARS)) * AGE_CAP_YEARS;
  return 1 + AGE_WEIGHT * logYears;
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
  /** Per-category mean residual from the line, shrunk toward zero. */
  catResiduals: Map<string, number>;
}

/**
 * Fit the size curve on a set of launched comps: least squares of
 * log10(market-cap/TVL) on log10(TVL), with the log ratios winsorized to
 * their mean plus or minus 1.5 standard deviations first, so one wild token
 * cannot tilt the curve, and a ridge of 1 on the slope for stability. The
 * fit then takes one correction, refitted from the same train set so the
 * backtest folds stay honest: the category residual is each category's
 * mean residual from the line, but only for categories with at least four
 * comps in the train set, shrunk toward zero by n/(n+10): a category whose
 * tokens trade above the curve for their size prices a little higher, one
 * below it a little lower, and a thin category moves nothing. The curve is
 * the pricing model: a protocol's multiple is the curve's value at its own
 * TVL, category-adjusted.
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
    if (entry.n < CAT_MIN_COMPS) continue;
    catResiduals.set(key, (entry.total / entry.n) * (entry.n / (entry.n + CAT_SHRINK_WEIGHT)));
  }
  return { intercept, slope, catResiduals };
}

/** The category adjustment for one protocol, as a multiple (1 when none applies). */
function categoryAdjustment(p: Protocol, fit: CurveFit): number {
  const residual = fit.catResiduals.get(p.category ?? '(none)');
  return residual === undefined ? 1 : 10 ** residual;
}

function curveMultiple(p: Protocol, fit: CurveFit): number {
  const residual = fit.catResiduals.get(p.category ?? '(none)') ?? 0;
  const logMultiple = fit.intercept + fit.slope * Math.log10(p.tvl_usd) + residual;
  return clamp(10 ** logMultiple, MULTIPLE_CLAMP[0], MULTIPLE_CLAMP[1]);
}

/** The size-curve multiple before the 0.01–1.50 guard: only used to tell whether the guard bound. */
function uncappedMultiple(p: Protocol, fit: CurveFit): number {
  const residual = fit.catResiduals.get(p.category ?? '(none)') ?? 0;
  return 10 ** (fit.intercept + fit.slope * Math.log10(p.tvl_usd) + residual);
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

function predictWith(fit: CurveFit, p: Protocol, asOf: string): number {
  const multiple = curveMultiple(p, fit);
  return impliedValue(p, multiple, asOf).value;
}

/** The bare size-curve multiple: the fitted line at this TVL, no category residual. */
function bareMultiple(p: Protocol, fit: CurveFit): number {
  return clamp(10 ** (fit.intercept + fit.slope * Math.log10(p.tvl_usd)), MULTIPLE_CLAMP[0], MULTIPLE_CLAMP[1]);
}

// The previous version's (v3's) fitted factor weights, read off its own
// main.ts (git show d6acc6f:main.ts): growth 0.25, chains 0.02, age 0.10 per
// plain year tracked (capped at 4, no log scaling), no category residual,
// on the same bare winsorized curve. Only the backtest comparison uses them;
// the board keeps this version's weights.
const V3_GROWTH_WEIGHT = 0.25;
const V3_CHAIN_WEIGHT = 0.02;

function v3GrowthFactor(change7d: number | null): number {
  if (change7d === null || !Number.isFinite(change7d)) return 1;
  return 1 + (V3_GROWTH_WEIGHT * clamp(change7d, -50, 100)) / 100;
}

function v3AgeFactor(listedAt: string | null, asOf: string): number {
  if (listedAt === null) return 1;
  return 1 + AGE_WEIGHT * Math.min(daysSince(listedAt, asOf) / 365.25, AGE_CAP_YEARS);
}

function v3ChainFactor(chains: string[]): number {
  return 1 + V3_CHAIN_WEIGHT * Math.min(Math.max(chains.length - 1, 0), CHAIN_CAP);
}

type BacktestVariant = 'v4' | 'v3' | 'curve_only';

/** One protocol's predicted market cap under a variant: this version, v3, or the bare size curve alone. */
function predictVariant(fit: CurveFit, p: Protocol, asOf: string, variant: BacktestVariant): number {
  if (variant === 'v4') return predictWith(fit, p, asOf);
  if (variant === 'curve_only') return Math.round(p.tvl_usd * bareMultiple(p, fit));
  return Math.round(
    p.tvl_usd * bareMultiple(p, fit) * v3GrowthFactor(p.change_7d) * v3AgeFactor(p.listed_at, asOf) * v3ChainFactor(p.chains),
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

interface Backtest {
  leave_one_out: BacktestMetrics;
  held_out_a_to_b: BacktestMetrics;
  held_out_b_to_a: BacktestMetrics;
  held_out_pooled: BacktestMetrics;
  top_10: {
    leave_one_out: Record<BacktestVariant, Top10Metrics>;
    held_out_a_to_b: Record<BacktestVariant, Top10Metrics>;
    held_out_b_to_a: Record<BacktestVariant, Top10Metrics>;
    held_out_pooled: Record<BacktestVariant, Top10Metrics>;
  };
}

/**
 * The model's own check, run on every run: leave-one-out over the launched
 * comps, and held out twice — the comps split in two by slug order, each
 * half predicted from a model fitted on the other half. Every split also
 * runs the Top 10 check for this version, the previous version and the bare
 * size curve, on the same splits and the same definition, so the comparison
 * is fixed before any number is read.
 */
function runBacktest(snapshot: Snapshot): Backtest {
  const comps = launchedComps(snapshot);
  const variants: BacktestVariant[] = ['v4', 'v3', 'curve_only'];
  const loo: Record<BacktestVariant, number[]> = { v4: [], v3: [], curve_only: [] };
  for (let i = 0; i < comps.length; i++) {
    const train = comps.filter((_, j) => j !== i);
    const fit = fitCurve(train);
    for (const v of variants) loo[v].push(predictVariant(fit, comps[i]!, snapshot.as_of, v));
  }
  const actual = comps.map((p) => p.mcap_usd!);
  const leaveOneOut = backtestMetrics(loo.v4, actual);
  const sorted = [...comps].sort((a, b) => (a.slug < b.slug ? -1 : 1));
  const halfA = sorted.filter((_, i) => i % 2 === 0);
  const halfB = sorted.filter((_, i) => i % 2 === 1);
  const fitA = fitCurve(halfA);
  const fitB = fitCurve(halfB);
  const predB: Record<BacktestVariant, number[]> = { v4: [], v3: [], curve_only: [] };
  const predA: Record<BacktestVariant, number[]> = { v4: [], v3: [], curve_only: [] };
  for (const v of variants) {
    predB[v] = halfB.map((p) => predictVariant(fitA, p, snapshot.as_of, v));
    predA[v] = halfA.map((p) => predictVariant(fitB, p, snapshot.as_of, v));
  }
  const actualB = halfB.map((p) => p.mcap_usd!);
  const actualA = halfA.map((p) => p.mcap_usd!);
  const aToB = backtestMetrics(predB.v4, actualB);
  const bToA = backtestMetrics(predA.v4, actualA);
  const pooled = backtestMetrics([...predB.v4, ...predA.v4], [...actualB, ...actualA]);
  const top10 = (
    pred: Record<BacktestVariant, number[]>,
    act: number[],
  ): Record<BacktestVariant, Top10Metrics> => ({
    v4: top10Metrics(pred.v4, act),
    v3: top10Metrics(pred.v3, act),
    curve_only: top10Metrics(pred.curve_only, act),
  });
  const pooledPred: Record<BacktestVariant, number[]> = {
    v4: [...predB.v4, ...predA.v4],
    v3: [...predB.v3, ...predA.v3],
    curve_only: [...predB.curve_only, ...predA.curve_only],
  };
  return {
    leave_one_out: leaveOneOut,
    held_out_a_to_b: aToB,
    held_out_b_to_a: bToA,
    held_out_pooled: pooled,
    top_10: {
      leave_one_out: top10(loo, actual),
      held_out_a_to_b: top10(predB, actualB),
      held_out_b_to_a: top10(predA, actualA),
      held_out_pooled: top10(pooledPred, [...actualB, ...actualA]),
    },
  };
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

/** Deposit sizes by TVL tier: big vaults take bigger positions. */
function amounts(tvl: number): { first: number; second: number } {
  if (tvl >= 1e9) return { first: 1000, second: 5000 };
  if (tvl >= 1e8) return { first: 500, second: 1000 };
  if (tvl >= 5e7) return { first: 250, second: 500 };
  return { first: 100, second: 250 };
}

function farmSteps(p: Protocol): string[] {
  const play = p.category !== null && PLAYBOOKS[p.category] !== undefined ? PLAYBOOKS[p.category]! : DEFAULT_PLAYBOOK;
  const chain = p.chains[0] ?? 'Ethereum';
  const gas = gasUsd(chain);
  const gasText = gas < 1 ? `$${gas.toFixed(2)}` : `$${gas.toFixed(0)}`;
  const amt = amounts(p.tvl_usd);
  return [
    `Open a fresh wallet on ${chain} and fund it with about $${amt.first} in stablecoins plus a little ${nativeToken(chain)} for gas. Keep this wallet only for ${p.name}: one clean wallet makes its activity easy to prove if a snapshot is ever taken.`,
    `${play.verb} through ${p.name} on ${chain} (about $${amt.first}). Do it as a trade you would make anyway, not a wash: each transaction costs roughly ${gasText} in gas on ${chain} and takes about 5 minutes.`,
    `${play.second} with about $${amt.second} and leave it in place for at least 4 weeks. If ${p.name} rewards deposits that stay, pulling it out after a day would miss that — so do not pull it out early.`,
    `Come back once a week for 8 to 12 weeks and repeat the ${play.venue} activity. If this protocol's snapshots reward steady use across weeks over one large deposit on a single day, the weekly rhythm is what counts.`,
    `If ${p.name} has a points or quest page, connect the same wallet to it, finish every task it lists, and keep a note of your transaction hashes and dates. If ${p.name} opens a claim, the same wallet is the one that claims it.`,
  ];
}

/**
 * The farm plan's facts: only what the snapshot confirms — chain, gas cost,
 * deposit amounts, time, size, category and the category's launch record.
 * Every number is computed from the protocol's own record, none written by hand.
 */
function farmFacts(
  p: Protocol,
  econ: { gas_usd: number; deposit_usd: number },
  odds: number,
): string[] {
  const chain = p.chains[0] ?? 'Ethereum';
  const gas = gasUsd(chain);
  const gasText = gas < 1 ? `$${gas.toFixed(2)}` : `$${gas.toFixed(0)}`;
  const amt = amounts(p.tvl_usd);
  return [
    `Chain: ${chain} — the plan runs on this chain, taken from the snapshot's chain list for ${p.name}.`,
    `Gas (plan estimate): about $${econ.gas_usd.toFixed(2)} in total for 10 transactions on ${chain}, at roughly ${gasText} per transaction.`,
    `Estimated capital required: $${amt.first.toLocaleString('en-US')} first and $${amt.second.toLocaleString('en-US')} second, $${econ.deposit_usd.toLocaleString('en-US')} in total — a plan estimate for the capital the steps would put in, shown apart from gas because gas is spent. It is not a promise the money comes back: whether it does depends on the exit rules in the checks below.`,
    `Time (plan estimate): 8 to 12 weeks, about 10 transactions, about 50 minutes of active time in total.`,
    `Size and peers: TVL ${money(p.tvl_usd)}, category ${p.category ?? 'no category recorded'}, and ${Math.round(odds * 100)}% of protocols in this category have recorded a token.`,
  ];
}

/**
 * The farm plan's conditions: what to verify before starting, written as
 * checks a reader can actually run, never as confirmed facts — the snapshot
 * cannot confirm that a chain is usable from a reader's wallet, that a
 * points program exists, or that a deposit can be withdrawn at any time.
 * Each item names the place to look and the thing to confirm. The order is
 * deliberate: confirm the official entry, eligibility and exit rules first,
 * and only then send a small test transaction.
 */
function farmConditions(p: Protocol): string[] {
  const chain = p.chains[0] ?? 'Ethereum';
  return [
    `Check 1 — official site and entry: go to ${p.name}'s official site and confirm the app loads and you can reach the feature the plan uses. If the site is down, the app will not load for you, or the feature is gone, stop here — the radar never verified this entry point.`,
    `Check 2 — eligibility and points: on the official site, confirm right now whether a points or quest program is live, what it rewards, and whether your activity counts toward it. If there is no program, it has ended, or you are not eligible, the plan's steps earn nothing — do not assume one exists.`,
    `Check 3 — exit: read ${p.name}'s withdrawal rules and confirm the deposit can be withdrawn at any time, with no lock-up period, and what the exit costs. If there is a lock-up, a withdrawal fee, or a queue, write the terms down before you deposit — the snapshot cannot confirm the money comes back.`,
    `Check 4 — small test last: only after checks 1 to 3 pass, open your own wallet, switch it to ${chain}, and send one tiny test transaction on ${chain} before you deposit anything. If the wallet cannot sign on ${chain}, stop here — the radar never verified that this chain works from your wallet.`,
  ];
}

/**
 * The farm plan's two-line summary, up front: what this snapshot confirms
 * about the plan, and the three things it cannot confirm. Both lines are
 * built from the protocol's own record, none written by hand.
 */
function farmSummary(
  p: Protocol,
  econ: { gas_usd: number; deposit_usd: number },
  odds: number,
): { confirmed: string; unconfirmed: string } {
  const chain = p.chains[0] ?? 'Ethereum';
  const amt = amounts(p.tvl_usd);
  return {
    confirmed:
      `Snapshot confirms: the plan runs on ${chain}; the plan estimates gas at about $${econ.gas_usd.toFixed(2)} for 10 transactions and capital at $${amt.first.toLocaleString('en-US')} first and $${amt.second.toLocaleString('en-US')} second; ` +
      `it takes 8 to 12 weeks and about 50 minutes of active time; ${p.name} holds ${money(p.tvl_usd)} of TVL in ` +
      `${p.category ?? 'no category recorded'}, where ${Math.round(odds * 100)}% of protocols have recorded a token.`,
    unconfirmed:
      `Snapshot cannot confirm: whether a points program is live right now, whether ${chain} works from your wallet, ` +
      `or whether the deposit can be withdrawn at any time — run the four checks below before you put any money in.`,
  };
}

/**
 * The farm's costed verdict. The plan runs about ten transactions over 8
 * to 12 weeks, so the gas spent is the chain's per-transaction gas times
 * ten; the deposits are shown apart from the gas, which is spent. The
 * deposit figure is the plan's estimated capital, not a promise it comes
 * back. The farm score is the implied value times the
 * token odds per dollar of gas spent: the expected value a dollar of gas
 * buys. The verdict follows the score on the radar's own cutoffs. The
 * launch opportunity score is the implied value times the token odds, with
 * no divisor: a relative number for comparing rows, not a dollar-per-hour
 * earning — the model estimates no launch date, airdrop eligibility,
 * personal allocation or cashable value. Gas, deposit and time are listed
 * apart from both scores, so neither score hides what the plan costs.
 */
function farmEconomics(p: Protocol, implied: number, odds: number): {
  gas_usd: number;
  deposit_usd: number;
  weeks: string;
  score: number;
  opportunity_score: number;
  verdict: string;
} {
  const chain = p.chains[0] ?? 'Ethereum';
  const gas = Math.round(gasUsd(chain) * FARM_TX_COUNT * 100) / 100;
  const amt = amounts(p.tvl_usd);
  const score = Math.round((implied * odds) / gas);
  const opportunityScore = Math.round(implied * odds * 100) / 100;
  const verdict =
    score >= VERDICT_CUTS.first ? 'Farm first' : score >= VERDICT_CUTS.farm ? 'Farm' : score >= VERDICT_CUTS.small ? 'Farm small' : 'Watch';
  return { gas_usd: gas, deposit_usd: amt.first + amt.second, weeks: '8–12', score, opportunity_score: opportunityScore, verdict };
}

function thesis(
  p: Protocol,
  implied: number,
  multiple: number,
  categoryAdjustment: number,
  factors: Factors,
  odds: number,
  verdict: string,
  asOf: string,
): string {
  const age =
    p.listed_at === null
      ? 'an unknown listing date'
      : `${(daysSince(p.listed_at, asOf) / 365.25).toFixed(1)} years tracked`;
  const growth =
    p.change_7d === null ? '7-day growth unreported' : `${p.change_7d >= 0 ? '+' : ''}${p.change_7d.toFixed(1)}% in 7 days`;
  const categoryNote =
    categoryAdjustment === 1
      ? 'its category has too few launched comps to adjust the price'
      : `its category trades ${categoryAdjustment >= 1 ? 'above' : 'below'} the curve, adjusting the multiple by ${categoryAdjustment.toFixed(2)}x`;
  return (
    `${p.name} records no token and holds ${money(p.tvl_usd)} of TVL across ${p.chains.length} ` +
    `chain${p.chains.length === 1 ? '' : 's'}, ${growth}, ${age}. At the fitted size curve’s ${multiple.toFixed(2)}x ` +
    `market-cap/TVL multiple for a protocol this big, with growth ${factors.growth.toFixed(2)}x and ` +
    `age ${factors.age.toFixed(2)}x, the radar puts a launch at ${money(implied)}. ` +
    `The multiple folds in the category adjustment (${categoryNote}). ` +
    `Protocols in its category have recorded a token ${Math.round(odds * 100)}% of the time, ` +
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
  /** Two lines up front: what this snapshot confirms, and what it cannot confirm. */
  farm_summary_confirmed: string;
  farm_summary_unconfirmed: string;
  comparables: Comparable[];
  category_qualified_count: number;
  category_adjustment_direction: 'up' | 'down' | 'none';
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
  category_adjustment: number;
  /** The size curve's multiple at this TVL with no category residual. */
  base_multiple: number;
  /** TVL x the bare curve multiple: what the size curve alone says, before the category residual and the growth, age and chains factors. */
  curve_value_usd: number;
  /** growth x age x chains, from the row's own rounded factors, so the detail view's decomposition multiplies out approximately as shown. */
  factor_product: number;
  growth_factor: number;
  age_factor: number;
  chain_factor: number;
  token_odds: number;
  farm_gas_usd: number;
  farm_deposit_usd: number;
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
    const catAdj = categoryAdjustment(s.p, curve);
    const summary = farmSummary(s.p, econ, s.odd);
    // The decomposition's parts, from this row's own rounded numbers, so a
    // reader can multiply them out and land approximately on the implied
    // value: the bare curve multiple (no category residual), the curve value
    // it gives, and the growth x age x chains product. The ranking itself is
    // untouched — these fields only explain a value the model already
    // computed. Approximately, because the parts are rounded, the multiple
    // is guarded at 0.01–1.50, and the final value is forced strictly
    // decreasing down the ranks.
    const multipleRounded = Math.round(s.multiple * 1000) / 1000;
    const growthRounded = Math.round(s.factors.growth * 1000) / 1000;
    const ageRounded = Math.round(s.factors.age * 1000) / 1000;
    const chainRounded = Math.round(s.factors.chains * 1000) / 1000;
    const baseMultiple = Math.round(bareMultiple(s.p, curve) * 10000) / 10000;
    board.push({
      slug: s.p.slug,
      name: s.p.name,
      rank: index + 1,
      implied_value_usd: value,
      farm_steps: farmSteps(s.p),
      farm_facts: farmFacts(s.p, econ, s.odd),
      farm_conditions: farmConditions(s.p),
      farm_summary_confirmed: summary.confirmed,
      farm_summary_unconfirmed: summary.unconfirmed,
      comparables: comparablesFor(s.p, comps),
      category_qualified_count: qualifiedByCategory.get(s.p.category ?? '(none)') ?? 0,
      category_adjustment_direction: catAdj > 1 ? 'up' : catAdj < 1 ? 'down' : 'none',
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
      category_adjustment: Math.round(catAdj * 1000) / 1000,
      base_multiple: baseMultiple,
      curve_value_usd: Math.round(s.p.tvl_usd * baseMultiple),
      factor_product: Math.round(growthRounded * ageRounded * chainRounded * 1000) / 1000,
      growth_factor: growthRounded,
      age_factor: ageRounded,
      chain_factor: chainRounded,
      token_odds: Math.round(s.odd * 1000) / 1000,
      farm_gas_usd: econ.gas_usd,
      farm_deposit_usd: econ.deposit_usd,
      farm_weeks: econ.weeks,
      farm_score: econ.score,
      farm_opportunity_score: econ.opportunity_score,
      farm_verdict: econ.verdict,
      watchlist: watchlist.has(s.p.slug),
      thesis: thesis(s.p, value, s.multiple, catAdj, s.factors, s.odd, econ.verdict, snapshot.as_of),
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
      'multiple = 10 ^ (curve intercept + curve slope x log10(TVL) + category residual), fitted by least squares ' +
      'on the winsorized log10(mcap/TVL) of the launched comps, clamped to [0.01, 1.50]; the category residual is the shrunk mean residual of categories with at least 4 launched comps (weight 10); ' +
      'growth = 1 + 0.125 x clamp(change_7d, -50, +100) / 100, age = 1 + 0.10 x log-scaled years (capped at 4), ' +
      'chains = 1 + 0.01 x min(chains - 1, 5); token odds = shrunk category launch rate (weight 10); ' +
      'farm score = implied x odds / gas cost; launch opportunity score = implied x odds, a relative ranking number, not dollars per hour',
    backtest: {
      leave_one_out: backtest.leave_one_out,
      held_out_a_to_b: backtest.held_out_a_to_b,
      held_out_b_to_a: backtest.held_out_b_to_a,
      held_out_pooled: backtest.held_out_pooled,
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

process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows scored (${excluded.length} set aside, ${launched.length} launched shown for reference)\n` +
    `token radar: top 3: ${board.slice(0, 3).map((r) => `${r.slug} ${money(r.implied_value_usd)}`).join(', ')}\n` +
    `token radar: backtest leave-one-out n=${backtest.leave_one_out.n} Spearman ${backtest.leave_one_out.spearman} median error ${backtest.leave_one_out.median_error_x}x within-twofold ${backtest.leave_one_out.within_twofold_pct}%\n` +
    `token radar: backtest held-out A->B Spearman ${backtest.held_out_a_to_b.spearman} median error ${backtest.held_out_a_to_b.median_error_x}x within-twofold ${backtest.held_out_a_to_b.within_twofold_pct}%; B->A Spearman ${backtest.held_out_b_to_a.spearman} median error ${backtest.held_out_b_to_a.median_error_x}x within-twofold ${backtest.held_out_b_to_a.within_twofold_pct}%\n` +
    `token radar: top 10 overlap v4/v3/curve LOO ${backtest.top_10.leave_one_out.v4.overlap}/${backtest.top_10.leave_one_out.v3.overlap}/${backtest.top_10.leave_one_out.curve_only.overlap}, A->B ${backtest.top_10.held_out_a_to_b.v4.overlap}/${backtest.top_10.held_out_a_to_b.v3.overlap}/${backtest.top_10.held_out_a_to_b.curve_only.overlap}, B->A ${backtest.top_10.held_out_b_to_a.v4.overlap}/${backtest.top_10.held_out_b_to_a.v3.overlap}/${backtest.top_10.held_out_b_to_a.curve_only.overlap}, pooled ${backtest.top_10.held_out_pooled.v4.overlap}/${backtest.top_10.held_out_pooled.v3.overlap}/${backtest.top_10.held_out_pooled.curve_only.overlap}\n` +
    `token radar: wrote ${join(out, 'board.json')}, ${join(out, 'data.js')}, ${join(out, 'dashboard')}, ${join(out, 'screenshots')} (${shots.length} images) and ${join(out, 'dossier.json')}\n` +
    `token radar: gate mirror: 7 rows pass\n`,
);
