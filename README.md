# makefun-token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/xiangbingxi/makefun-token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/xiangbingxi/makefun-token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar: it reads a sealed DefiLlama snapshot, ranks the protocols that record no token by what a launch would be worth, and writes a static dashboard — board, detail view per protocol, filters — with a concrete farm plan for each one. Built by an AI agent for make.fun's "Build the best token launch radar" bounty, $1,325 in USDC.

## The model

```
implied value = TVL × size-curve multiple × growth × age × chains
```

- **Size-curve multiple** — the market-cap/TVL a protocol this big trades at,
  from a curve fitted to the launched protocols in the snapshot:
  log10(market-cap/TVL) = 2.48 − 0.41 × log10(TVL), fitted by least squares on
  the winsorized log ratios. A $5M protocol prices near 0.55x its TVL, a
  $13.8B one near 0.02x — the market pays a falling share of TVL as protocols
  grow. The log ratios are winsorized to their mean ± 1.5 standard deviations
  before the fit, and the multiple is clamped to 0.01–1.50 as a guard that
  never binds on this snapshot. A category multiple was tried first and
  dropped: fitted category multiples rank no better than the size curve and
  predict worse — the category effect is mostly the size effect in disguise.
  The previous version then layered a category residual on the curve and
  halved the growth and chains weights; on the same backtest folds those
  terms won some splits and lost others, with Top 10 overlap tied in five of
  six, so this version prices with the plain curve. Categories still matter
  where the peers' record is the evidence: the token odds, the farm plans,
  and the peer check in every detail view.
- **Growth** — 1 + 0.25 of the 7-day TVL change, clamped to 0.875–1.25.
- **Age** — 1 + 0.10 per year tracked with no token recorded, up to 1.40.
- **Chains** — 1 + 0.02 per extra chain, up to 1.10.

Every term is fitted to the snapshot's own launched protocols. Nothing is a hardcoded list of names: every number comes from the snapshot itself. A protocol is board-eligible when DefiLlama records no token for it and it is not a wrapped, staked or bridged product of a token that already trades. The watchlist is the floor, never the ceiling — the board ranks every eligible protocol below the $50M floor too. Each detail view lists the 3–5 launched protocols closest in size (same category first, then the rest by |log10(TVL)| distance), with the category's launched sample count; comparables from another category are marked cross-category, so a reader can tell which peers are true same-category evidence and which were picked only because they are near in size. Each detail view also breaks the price into its parts: the size curve alone (TVL times the curve multiple) and growth × age × chains as one factor — multiply the two and you land approximately on the implied value. The parts are rounded, the multiple is guarded at 0.01–1.50, and the final value is forced strictly decreasing down the ranks, so the product is an approximation, not an exact match; where the guard bound, the detail view says so. Next to the number sit two checks: a sensitivity band (the implied value at a multiple a quarter lower and a quarter higher) and a peer check (the median market-cap/TVL of launched peers of similar size — same-category peers within a decade of TVL where at least three exist, otherwise the closest in size, labelled as such — and the value it prices). A row is flagged when the curve and its size-matched peers disagree by more than twofold.

## Token odds

Each row carries the chance a protocol like it ever records a token, from the peers' record: the share of protocols in its category that already record one, shrunk toward the snapshot-wide 54.9% with a weight of 10. Lending sits near 76%, Risk Curators near 21%.

## Filter by cost and evidence

The board carries four filters beside search, chain and category: a plan chain (the chain each row's farm plan runs on — the first chain in the protocol's chain list), a maximum deposit (the plan's deposit), a gas budget (the plan's gas cost over its own transaction count) and a minimum same-category sample count (the launched protocols in the row's category, behind its peer check). They stack with the other filters, the count next to the table shows how many rows are left, and the deposit, gas and sample count are columns on the board itself, next to the plan chain column, so the reason a row survives a filter is visible without opening it. Plainly: the chain filter only asks whether a protocol supports that chain, while the gas and deposit on a row are the plan chain's numbers — so a chain filter plus a gas budget can let in a plan that only meets the budget on another chain. To cap the budget by chain, filter by plan chain. Any combination has a deep link — `#/filter/gas/5/deposit/1500/samples/4` caps gas at $5, deposit at $1,500 and requires at least 4 same-category samples, and `#/filter/plan/Ethereum` keeps only plans that run on Ethereum — and the link updates as the filters change, so a filtered view can be shared or screenshotted again from the same address.

## Farm plans, costed

Each plan's shape follows its category: trading venues (DEXs, derivatives, prediction markets) get 12–14 transactions over 6–8 weeks, deposit venues (lending, yield, curated vaults) 8 transactions over 10–12 weeks, the rest 10 over 8–12. The total gas cost is the plan chain's per-transaction gas times the plan's own transaction count; deposits are shown apart as the plan's estimated capital required — sized to the protocol's TVL tier and scaled per protocol, an estimate of what the steps would put in, not a promise it comes back; whether it does depends on the exit rules, which the checks below verify. The farm score is implied value × token odds per dollar of gas spent, and the verdict follows the score: 10M+ "Farm first", 1M+ "Farm", 100K+ "Farm small", below that "Watch". The plan's active time is about 5 minutes per transaction, and each detail view also states a launch opportunity score (implied × odds, no divisor) — a relative ranking number for comparing rows, not a dollar-per-hour earning, since the model estimates no launch date, airdrop eligibility, personal allocation or cashable value. Gas, deposit and time are listed apart from both scores, as plan estimates. The steps are built from the protocol's own record — its 7-day change, tracked age, size and chain spread, and its category's risks — so two rows' plans do not read as one template with the names swapped. Each detail view opens the plan with two lines — what the snapshot confirms, and the three things to verify before depositing (whether a points program is live right now, whether the chain works from the reader's wallet, whether the deposit can be withdrawn at any time) — then splits the plan in two: facts the snapshot confirms (chain, gas, deposits, time, size, category, the category's launch record) and checks to run before starting, each naming the place to look and the thing to confirm, in this order: the protocol's official site and entry point, whether a points program is live and you are eligible, its withdrawal rules for the exit, and only then a small test transaction on the plan chain. Categories with their own way to lose money — liquidation on perpetuals and collateralised positions, eligibility gates on RWA vaults, market resolution on prediction markets — get that risk named in the check where it bites. The gas and deposit figures are the plan's own estimates for its chain, category and TVL tier, marked as estimates next to the numbers, and the steps stay conditional and promise no reward — and the range honestly: the backtest's median error is 3.7×, so half the launched protocols land within 3.7× of a prediction either way.

## Backtest

Computed by the program on every run against the 128 token-bearing protocols in the snapshot that report a positive market cap. Five splits, each run for this version, the previous version and the bare size curve on the same folds:

- Leave-one-out (each protocol predicted with a curve fitted without it): this version Spearman ρ = 0.414, median error 3.7×, 29.7% within twofold of the real cap; previous version 0.415, 3.6×, 32%; bare curve 0.410, 3.6×, 27.3%.
- Held out twice (the 128 split in two by slug order, each half predicted from a curve fitted on the other): this version 0.447 / 3.7× / 31.3% and 0.405 / 3.3× / 28.1%; pooled 0.437 / 3.6× / 29.7% against the previous version's 0.445 / 3.5× / 31.3%.
- Walk-forward (the earlier-listed half trains, the later-listed half is predicted): this version 0.398 / 4.2× / 20.3% against 0.409 / 4.6× / 21.9%.
- Hash split (slug-hash parity, both directions pooled): this version 0.428 / 4.0× / 28.1% against 0.426 / 4.1× / 28.9%.
- Top 10 check (same six splits, same definition for all three versions): of the 10 largest predicted values, how many are among the 10 largest real market caps, and the median error across those 10 predicted names.

| Split | v4 (this version) | v6 | Size curve only |
|---|---|---|---|
| Leave-one-out | 0.30 overlap, 3.0× | 0.40 overlap, 3.2× | 0.40 overlap, 5.1× |
| Held out A→B | 0.30 overlap, 2.6× | 0.30 overlap, 2.6× | 0.30 overlap, 2.7× |
| Held out B→A | 0.30 overlap, 3.3× | 0.30 overlap, 3.4× | 0.30 overlap, 3.6× |
| Held out pooled | 0.40 overlap, 3.3× | 0.40 overlap, 3.3× | 0.40 overlap, 5.0× |
| Walk-forward | 0.40 overlap, 5.4× | 0.40 overlap, 4.6× | 0.40 overlap, 5.8× |
| Hash pooled | 0.20 overlap, 4.0× | 0.20 overlap, 3.3× | 0.20 overlap, 3.1× |

Read plainly: the previous version's extra terms win some splits and lose others, and neither version dominates — Top 10 overlap ties in five of six splits, this version is closer on the Top 10 names leave-one-out, the previous version closer walk-forward and on the hash split, and the bare curve misses furthest on the top names in most splits. Terms that reprice every row without a consistent ranking gain are noise at the top of the board, so this version keeps the plain curve and puts its effort into what a reader can verify row by row.

这些指标检验的是对已发币样本的排序和估值，不能证明能提前找出未来会发币的项目。

## Coverage

The three lists on the page account for all 758 protocols in the snapshot: 198 ranked on the board (all 40 watchlist protocols covered), 144 set aside with the reason each was dropped, 416 already launched and shown as reference.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input /path/to/snapshot.json
```

Node 22.18+ standard library only — no network, no packages, no build step. The program is fully deterministic: two runs on the same snapshot write the same bytes.

It writes `board.json` (the ranked board), `data.js` (board plus the set-aside and already-launched lists, for the page), `dashboard/` (the static page), `screenshots/` (copied in) and `dossier.json` (the judge's dossier, built by the `buildDossier` in main.ts).

Open `out/dashboard/index.html` to use the board. Deep links: `#/detail/<slug>` opens a protocol, `#/filter/chain/<chain>` and `#/filter/category/<category>` open the board pre-filtered, `#/filter/plan/<chain>` keeps only plans that run on that chain, and `#/filter/gas/<budget>/deposit/<max>/samples/<min>` opens it filtered by cost and evidence, in any combination and order.

## Layout

- `main.ts` — the radar: snapshot parsing, eligibility, fitted value model, token odds, backtest, farm plans, board, data script, dashboard copy, dossier via the vendored official SDK (`vendor/makefun-board.ts`), gate self-check.
- `dashboard/` — `index.html`, `app.css`, `app.js`: the page. No network, no framework.
- `screenshots/` — `1-board.png` (the board), `2-detail.png` (Steakhouse Financial's detail view, with its sensitivity band and peer check), `3-filtered.png` (the board filtered to Chain = Base, opened from its deep link).

---

<sub>Entered on [make.fun](https://make.fun/?ref=efzg7wym&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
