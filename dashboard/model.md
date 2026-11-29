# Token Radar — the model, in prose

This page answers one question: **for each DeFi protocol that has TVL but no
token, what would its token plausibly launch at, and is farming it worth the
gas?** This file is the written spec behind every number on screen. The page
itself is plain HTML, CSS and JavaScript opened from disk; nothing here is
fetched, and every figure in the tables comes from `rows.data` beside it, which
the build writes from the sealed snapshot.

## 1. What the snapshot gives, and what it withholds

The snapshot is a sealed list of 758 protocols. Each record carries ten fields:
slug, name, category, chains, `tvl_usd`, `change_7d`, `mcap_usd`, `listed_at`,
`gecko_id`, `symbol`. For a protocol that has not launched a token, the last
four are null — no market cap, no listing date, no GeckoTerminal id, no symbol.
That null-ness is the definition of pre-token used here; a protocol with a
market cap is not a candidate, because the market has already priced it.

The snapshot also names a watchlist of 40 slugs and a `floor_usd` of 50,000,000.
The floor is a house threshold on TVL, not a rule about which protocols matter.

## 2. The four lanes: all 758 protocols, none dropped

A ranking is only trustworthy if the reader can see what was left out and why.
The Universe tab partitions the snapshot into exactly four lanes that sum to
758:

- **Ranked board — 226.** Pre-token protocols that are either on the watchlist
  or below the 50M floor (186 of them below, 40 on the list, with overlap).
  These are the rows the board ranks.
- **Pre-token above the threshold — 63.** Pre-token and already large enough to
  clear the 50M bar. Shown with name, category and TVL, but not ranked: a
  threshold that silently swallows the biggest names would make the board a
  curiosity rather than a screen.
- **Live token — 416.** These already trade. Their multiple is measured
  (`mcap_usd / tvl_usd`), never modelled, and they are what the calibration is
  fitted on.
- **House-rule excluded — 53.** Centralised exchanges (a CEX has no launch
  question) and versioned copies, meaning names ending in a version marker such
  as V2 or V3, which describe an earlier protocol's successor rather than a new
  one.

226 + 63 + 416 + 53 = 758. The Universe tab prints that arithmetic, the lane
notes, and the names in the two set-aside lanes.

## 3. The core relation: market cap over TVL is a curve, not a constant

Take the live protocols with a real market cap and TVL over 100,000 (the floor
that keeps dust from steering the fit). For each, compute `mcap / tvl`. Regress
`log(mcap / tvl)` on `log(tvl)` using **Theil–Sen**: the median of the slopes
between every pair of points. The median-of-pairs estimator is used rather than
ordinary least squares because a handful of protocols trade at absurd multiples
(a memecoin-adjacent DEX, a points-farming venue) and a least-squares line would
be dragged by them; the median of pairwise slopes cannot be moved by a minority
of outliers.

The fit is a straight line in log-log space:

    log(mcap / tvl) = intercept + slope * log(tvl)

so in levels:

    mcap / tvl = exp(intercept) * tvl ^ slope

With the snapshot's own numbers this comes out at roughly `exp(2.989) = 19.9`
times TVL, times `tvl ^ -0.1417`. The negative slope is the interesting part: a
protocol with ten times the TVL carries about 7.2 times the market cap, not ten
times. Bigger pools are priced more cheaply per dollar of TVL, which is exactly
what a reader would expect and what a flat multiple would get wrong.

The residual standard deviation in logs is reported on the Calibration tab. It
is wide. Every number below therefore comes with a band of uncertainty, and the
page says so rather than printing a false precision.

## 4. Base multiple, and why it is not just the curve

The curve gives one number per TVL. Two corrections sit on top of it, both
shrunk so neither can run away:

**Category factor.** For each category, take the median residual of its live
protocols against the curve — how much the market actually pays for that kind
of protocol relative to what TVL alone implies. Then shrink toward 1 by peer
count with `K = 6`:

    factor = 1 + (median_residual - 1) * n / (n + K)

A category with 60 live peers keeps most of its signal; a category with one peer
is pulled almost back to neutral, because one protocol is an anecdote, not a
sector. Factors are clamped to a sane band so a thin category cannot produce a
100x board row.

**TVL band base.** The curve is a smooth function; the bands are what the peers
in each rung of TVL actually cleared. The board prints the median multiple for
the row's band alongside the curve value, so the reader can see when the curve
and the crowd disagree. Bands are a reading aid: the ranking uses the curve.

## 5. Growth and maturity: the two tilts

TVL alone says nothing about direction or age, and both move a launch multiple.

**Growth tilt.** `change_7d` is the snapshot's seven-day TVL change. It enters
linearly with a weight, is floored and capped, so a protocol bleeding TVL is
marked down and a protocol doubling is marked up — but neither to absurdity. A
protocol with no `change_7d` gets the neutral value, not a penalty: missing data
is not evidence of decay.

**Maturity tilt.** `listed_at` gives an age in days. Newer protocols are priced
more aggressively per TVL, older ones more conservatively, so the multiplier
falls linearly from a floor over a maturity window. A pre-token protocol has no
listing date at all — it has never been listed — so it receives a fixed
`unknown_age_days` stand-in and therefore a fixed maturity multiplier. This is
stated rather than hidden: the age column shows a dash for those rows.

## 6. Implied launch value

    implied = tvl * base_multiple * category_factor * growth_mult * maturity_mult

Rounded to whole dollars. Rows are sorted by `implied` descending, ties broken by
TVL then slug, and ranks are assigned 1..N with no gaps. The board refuses to
emit if two rows share an implied value or if ranks are not exactly 1..N: a
"ranking" where everything is equal is not a ranking.

Every row in the detail view shows the whole product, factor by factor, with the
band it sits in and the number of live peers behind each factor. Nothing on
screen is a number the reader cannot recompute from `rows.data`.

## 7. Token odds: turning a value into an expectation

A launch value is not money. It only becomes money if a token actually launches,
and most pre-token protocols never do. The board therefore estimates, from the
snapshot's own history, the share of protocols at a given age and TVL that do
carry a token. The estimate is a two-dimensional empirical bin: bucket the whole
snapshot by age band and TVL band, then take the fraction of protocols in each
cell that have a non-null market cap. That fraction is the row's `odds`.

This is deliberately crude and deliberately empirical. It is a frequency counted
from 758 real protocols, not a guess, and it carries the obvious caveat that the
snapshot is one moment rather than a cohort followed over time. What it buys is
the second number that matters:

    expected_value = implied * odds

A protocol with a spectacular implied value and a 6% launch odds is worth less in
expectation than a dull one with 55% odds, and the board shows both columns so
the reader can see that without doing the arithmetic.

## 8. Farm verdicts: costed in dollars per hour

"Farm this protocol" is advice, and advice without a cost is marketing. Each row
carries a plan costed against the position the model would actually put on:

- **Position size** scales with TVL: more tranches and larger clips for deeper
  pools, floored at a retail-sized minimum, so the plan is executable rather than
  theoretical.
- **Tranches** enter over several clips rather than one, because a single clip
  into a thin pool is how a farmer becomes the exit liquidity.
- **Gas and time** are charged per action: a cost per transaction and a number of
  minutes per action, both explicit constants in the model, converted to dollars.
- **Net per hour** is expected value minus cost, divided by the hours the plan
  consumes. **Payback** is capital at risk divided by net per hour, in days.
  **ROI** is net over capital, as a percentage.

The verdict is therefore falsifiable: if the gas assumption is wrong, the reader
can see by how much the answer moves. Steps are written as instructions a person
could follow — what to check, what to bridge, what to size, what to exit — not as
slogans.

## 9. Validation: the fit is tested on data it did not see

Calibration on all peers and then quoting the fit's own error would be
self-congratulation. The model splits the live peers 80/20, fits on the 80,
predicts the held-out 20, and reports the mean absolute error in logs. Two
baselines are printed beside it:

- **Baseline**: predicting every held-out protocol at the global median multiple.
- **Placebo**: a fit with the TVL slope forced to zero, i.e. a flat multiple
  dressed up as a model.

If the calibrated curve does not beat both, the curve is not earning its
complexity, and the Calibration tab would show that. The tab prints all three
errors rather than only the flattering one.

## 10. What this model does not claim

- It does not claim to know which protocols will launch. Odds are a frequency in
  a snapshot, not a forecast.
- It does not claim the multiple is precise. The residual spread in logs is
  large and is printed.
- It does not claim the snapshot is complete. 53 protocols are set aside under
  the house rules and the Universe tab names the rule for each.
- It does not claim farming is free. Every plan is costed, and a plan that does
  not clear its own gas is reported as such rather than dressed up.

The board is a screen, not a promise: it orders pre-token protocols by the value
the market's own live pricing implies, weights that value by the chance a token
appears, and charges the cost of acting on it. Everything it asserts is either
in the snapshot, in `rows.data`, or in this file.
