# Guarded Trend Holder

[![make.fun · u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/luochenty/btc-ledger-bot/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/luochenty/btc-ledger-bot/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

Entry for the [make.fun](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4) BTC Ledger bounty: trade ETH, SOL and RAY against BTC on 15-minute candles and keep the most BTC, scored as final BTC × (1 − max drawdown) on a future out-of-sample window.

## Strategy

Diversified guarded trend holding: three assets held in roughly equal thirds with a momentum-gated first entry, pyramiding on strength, and three guards (per-position stop −4%, trailing stop −8%, portfolio drawdown guard that flattens and cools down). Parameters were chosen on a robust objective across the practice window plus 192 synthetic windows (bootstrap, mirrored bear, shuffled chop, trending bull) instead of chasing the practice peak. See STRATEGY.md for the full description.

## Run

The entrypoint is `main.ts` (Node 22), driven by the bounty kit's local grader as described in the kit RULES.
