# Strategy: 2-hour momentum with an 8-hour trend confirmation on ETH

## The decision

For each asset (ETH, SOL, RAY, quoted in BTC, one 15-minute candle per line):

1. **Enter.** Buy 33% of total holdings when the asset's close is more than
   1.0% above its close 8 candles (2 hours) ago. For ETH the bar is 0.75%,
   but its close must also be above its close 32 candles (8 hours) ago.
2. **Hold.** Once in, hold to the end of the window. Do not exit on reversal.
3. **Stop.** Sell everything only if the price falls 3% below the fill price.
4. **Fallback.** If no trade has filled by step 200, buy 20% of the asset with
   the strongest 2-hour return, so the entry always clears the "at least one
   filled trade" bar (an entry with no filled trade takes no prize even at a
   score of 1.0).

## Why this shape

The score is final BTC x (1 - worst drawdown), so drawdown is multiplicative
and fees are the killer:

- The shipped momentum baseline scores **0.6209**: it trades 440 times and
  pays **0.232 BTC** in fees. This bot trades **3 times** and pays
  **0.0062 BTC**.
- 33% (not 40%) lets all three assets fill: 33% x 3 = 99% of holdings. At 40%
  the third buy is rejected for insufficient BTC.
- A 2-hour lookback enters a candle earlier than the 4-hour one v1 used, and
  ETH enters seven steps earlier still: v1 bought ETH at step 231, this
  version at step 224, 1.7% cheaper. Earlier entries catch more of each rally.
- ETH's bar is lower (0.75%) because ETH moves less than SOL and RAY, but a
  lone 2-hour blip is not enough for ETH: its 8-hour return must also be
  positive. Without that confirmation ETH buys a false early move (step 52 of
  the first half) and the first half falls to 0.9900; with it, the first half
  stays at 0.9949 while ETH still enters the real rally early. SOL and RAY
  need no confirmation: their 2-hour moves are sharp enough on their own
  (adding it to all three costs score: 1.0629).
- Exiting on reversal was tested and rejected by the backtest: it sells the
  rally too early (1.0297 vs 1.0476 for holding). Trailing stops also lost.
- Partial profit-taking lost: selling half at +10% scores 1.0611, at +5%
  1.0566 with 11 trades — the rally keeps going, so locking gains early
  gives up more than it saves.
- Mean reversion was tested and is ~neutral (1.00). Pyramid adds lost.
- A drawdown-triggered full exit whipsaws catastrophically: a 1% trigger
  scores 0.7520 with 136 trades, 1.5% scores 0.8022. A second buy after the
  first adds nothing (1.0635, and it raises the drawdown to 2.17%).
- The parameters sit on a plateau, not a peak: lookbacks 6-12 candles,
  thresholds +0.75% to +1.25%, sizes 30-33% all score 1.058-1.072, so the
  entry is not overfit to one exact number. The 8-hour confirmation is a
  round window, and the 0.75% ETH bar with it beats 0.50% (first half
  0.9897: too eager) and 1.00% (1.0657: the plain base without the
  confirmation's benefit).

## Measured results (practice window, Dec 1-4 2026, 288 steps)

Run by the kit's own local grader (`grade-local --driver process`), confirmed
byte-identical by an independent local simulator that replicates the house
engine exactly:

- **Score: 1.0715** (1,071,505,805,327 pBTC)
- Final BTC: 1.0928 (1,092,796,955,409 pBTC)
- Worst drawdown: 1.95% (19,483 ppm)
- Trades: 3, rejected: 0, fees: 0.0062 BTC
- Walk-forward halves: first half 0.9949, second half 1.0663
- v1 (4-hour momentum, tag `v1`): score 1.0588, final 1.0799, halves
  0.9929 / 1.0541. This version beats v1 on the full window and on both
  halves, with the same 3 trades and the same 1.95% drawdown.
- The three fills: RAY at step 43, ETH at step 224, SOL at step 230. All
  three assets ended the window up 7-10% against BTC, so the result does not
  rest on a single trade — but it does rest on the window having a rally at
  all, which the final window may not.

## What the final window can do

The final window (Dec 11-14) is a different 72 hours. If alts rally against
BTC the bot catches it; if they fall, it mostly stays in BTC and the fallback
trade keeps it prize-eligible at a small cost. The practice score is a
backtest, not a promise: 9,349 entries compete for 3 places, and the house
bots can hold a paid place. The 2-hour entries are one candle earlier than
v1's, which is a small, robust edge — not a new trade set.

## Implementation

One file, `main.ts`, no imports, erasable TypeScript. It reads candle lines
from stdin and answers each with one JSON decision before the next line is
sent. It keeps an exact ledger of its BTC balance and positions, replicating
the house engine, so it never sends an order the engine would reject for
insufficient BTC and never believes it holds a position whose buy was
rejected. It writes nothing to disk and nothing to stderr; it is fully
deterministic (no randomness, no clock, no environment, no network).
