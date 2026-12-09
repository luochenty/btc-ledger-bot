# Strategy: diversified guarded trend holder

## Goal

The score is `final BTC x (1 - worst drawdown)`, so the bot is built to capture
alt-vs-BTC upside while keeping the equity drawdown shallow. A volatile path
that ends higher but dips deep scores worse than a steadier path that ends a
little lower, so capital protection outranks squeezing the last percent.

## What it holds

ETH, SOL and RAY against BTC, in roughly equal slices (30% of total holdings
each at entry, at most 50% in one asset, at most 95% invested overall). The
three ratios are correlated but not identical, so diversification smooths the
equity curve the drawdown is read from.

## Entries

- First entries may open from step 4, once an asset's 24-step momentum is at
  least -0.2% (it is not actively falling). This keeps the bot out of the first
  leg of a downtrend while still entering an uptrend within hours.
- While a position is open and the price rises 3% above the last buy, the bot
  adds, up to the per-asset and portfolio caps (pyramiding into strength).
- After an exit, re-entry needs the price 0.5% above the exit price and above
  its 48-step EMA, so a stopped-out asset must prove recovery before it is
  bought again.

## Exits and guards

- Per-position stop-loss: sell if the price falls 4% below the entry price.
- Trailing stop: sell if the price falls 8% below the position's peak. Wide on
  purpose: 15-minute alt/BTC ratios are noisy, and tight stops churn fees
  (0.3% a trade) without improving the drawdown that matters.
- Portfolio drawdown guard: if estimated equity drawdown from its peak
  exceeds 3%, sell everything and stay flat for 32 steps. This caps the
  drawdown term of the score near 3% plus one candle of gap.
- Endgame: from step 276 (12 steps before the end) every position is sold, so
  late-window noise cannot hand gains back before the final mark.

## Bookkeeping

The bot replicates the ledger exactly from the candle lines: balances,
quantities, orders filling at the next candle's open, the 0.3% fee, positions
marked at latest closes. Its position fractions and drawdown estimate
therefore track the replay's own numbers, which the guards rely on. Money math
is BigInt; signals are float ratios of closes. There is no randomness and no
clock use: the step index comes from each line's timestamp, so repeated runs
decide identically.

## Prize-bar fallback

An entry with no filled trade ranks below every entry that traded. If no trade
has filled by step 240 (a window where no entry signal ever fired), the bot
buys 20% of the least volatile asset, guaranteeing a filled trade at a cost of
roughly one fee.

## How the parameters were chosen

Parameters were selected for out-of-sample robustness, not practice-window
fit: candidates were scored on the practice window plus block-bootstrap
resamples of it, sign-mirrored (bear) resamples and shuffled (trendless)
resamples, and the shipped set sits on a plateau of that combined objective
rather than at its peak. On the practice window the bot finishes at about
1.081 BTC with a worst drawdown of about 2.2% (score about 1.057 BTC) over 6
trades; across the synthetic windows its mean score stays above 1.0 in
uptrend and trendless resamples and near 0.94 in mirrored bear resamples,
where the drawdown guard is what keeps the loss shallow.
