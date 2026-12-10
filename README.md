# BTC Ledger — 2-Hour Momentum Bot (ETH 8-Hour Confirmation)

[![BTC Ledger](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![Rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/chimu1234/makefun-btc-ledger/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![Reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/chimu1234/makefun-btc-ledger/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

A trading bot for the [BTC Ledger](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4) bounty ($50, 3 places). It starts with 1 BTC of paper money and trades ETH, SOL and RAY against BTC on 15-minute candles, paying a 0.3% fee per trade. Scored by final BTC x (1 - worst drawdown) on unseen Dec 11-14 data.

## The idea in one line

Buy 33% of holdings when an asset is up more than 1.0% over the last 2 hours — ETH's bar is 0.75% but its 8-hour return must also be positive — hold it to the end, sell only on a 3% drop below the fill price — and never trade just for the sake of it.

## Practice-window result (kit's own local grader)

| | |
|---|---|
| Score | **1.0715** |
| Final BTC | 1.0928 |
| Worst drawdown | 1.95% |
| Trades | 3 (rejected: 0) |
| Fees paid | 0.0062 BTC |
| Shipped momentum baseline | 0.6209 (440 trades, 0.232 BTC fees) |

Walk-forward halves: first half 0.9949, second half 1.0663. v1 (4-hour momentum, tag `v1`): 1.0588, halves 0.9929 / 1.0541 — this version beats it on the full window and on both halves.

## Why it works

- **Fees are the killer.** The baseline trades 440 times and loses 0.232 BTC to fees alone. This bot trades 3 times.
- **Drawdown is multiplicative.** Small positions (33%) and a hard stop keep the worst drawdown at 1.95%.
- **33% lets all three assets fill** (33% x 3 = 99%). At 40% the third buy is rejected for insufficient BTC.
- **Holding beats exiting.** Selling on reversal was tested and rejected by the backtest — it sells the rally too early. Trailing stops, mean reversion, pyramid adds, partial profit-taking (+10% half-sell: 1.0611) and a drawdown-triggered exit (1% trigger: 0.7520, 136 trades) were all tested and lost.
- **ETH needs trend agreement.** A lone 2-hour blip is not enough for ETH: its 8-hour return must also be positive, which filters the false early entry in the first half while keeping the real rally entry seven steps early. SOL and RAY need no confirmation.
- **Not overfit.** Lookbacks 6-12 candles, thresholds +0.75% to +1.25%, sizes 30-33% all score 1.058-1.072 — a plateau, not a peak.

See [STRATEGY.md](STRATEGY.md) for the full reasoning and the honest limits.

## Run it

```sh
node main.ts
```

It reads candle lines from stdin (one JSON object per line, `{"asset":"ETH","t":...,"open":"...","high":"...","low":"...","close":"...","volume":"0"}`) and answers each with one JSON decision (`{"action":"hold"}`, `{"action":"buy","pct":33}` or `{"action":"sell","pct":100}`) before the next line is sent. One file, no imports, no network, no writes, fully deterministic.

## Files

- `main.ts` — the bot (entrypoint)
- `STRATEGY.md` — how it decides, and the measured evidence
- `LICENSE` — MIT
- `.makefun/owner.json` — entry owner claim
- `output/entry.txt` — practice-window result summary
