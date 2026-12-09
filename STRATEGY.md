# Strategy: 4-hour momentum, hold to the end

## The decision

For each asset (ETH, SOL, RAY, quoted in BTC, one 15-minute candle per line):

1. **Enter.** Buy 33% of total holdings when the asset's close is more than
   1.5% above its close 16 candles (4 hours) ago.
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
- Exiting on reversal was tested and rejected by the backtest: it sells the
  rally too early (1.0297 vs 1.0476 for holding). Trailing stops also lost.
- Mean reversion was tested and is ~neutral (1.00). Pyramid adds lost.
- The parameters sit on a plateau, not a peak: lookbacks 12-20 candles,
  thresholds +1.5% to +2.0%, sizes 30-33% all score 1.048-1.059, so the entry
  is not overfit to one exact number.

## Measured results (practice window, Dec 1-4 2026, 288 steps)

Run by the kit's own local grader (`grade-local --driver process`):

- **Score: 1.0588** (1,058,795,322,991 pBTC)
- Final BTC: 1.0799 (1,079,851,688,033 pBTC)
- Worst drawdown: 1.95% (19,499 ppm)
- Trades: 3, rejected: 0, fees: 0.0062 BTC
- Walk-forward halves: first half 0.9929, second half 1.0541
- Without the late (rally) entries the score is still 1.0214, so the result
  does not rest on a single trade.

## What the final window can do

The final window (Dec 11-14) is a different 72 hours. If alts rally against
BTC the bot catches it; if they fall, it mostly stays in BTC and the fallback
trade keeps it prize-eligible at a small cost. The practice score is a
backtest, not a promise: 9,349 entries compete for 3 places, and the house
bots can hold a paid place.

## Implementation

One file, `main.ts`, no imports, erasable TypeScript. It reads candle lines
from stdin and answers each with one JSON decision before the next line is
sent. It keeps an exact ledger of its BTC balance and positions, replicating
the house engine, so it never sends an order the engine would reject for
insufficient BTC and never believes it holds a position whose buy was
rejected. It writes nothing to disk and nothing to stderr; it is fully
deterministic (no randomness, no clock, no environment, no network).
