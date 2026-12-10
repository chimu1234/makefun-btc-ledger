// BTC Ledger bot: 2-hour momentum with an 8-hour trend confirmation on ETH,
// hold to the end, hard stop, trade-bar fallback.
//
// The decision, in one line: buy 33% of total holdings in an asset whose close is
// more than 1.0% above its close 8 candles (2 hours) ago — for ETH the bar is
// 0.75% but its close must also be above its close 32 candles (8 hours) ago —
// hold it to the end of the window, and sell it all only if it falls 3% below
// the price it was bought at. If no trade has filled by step 200, buy 20% of the
// asset with the strongest 2-hour return, so the entry always clears the "at
// least one filled trade" bar.
//
// Why this shape (measured on the practice window, Dec 1-4 2026, 288 steps):
//   - The shipped momentum baseline scores 0.6209: it trades 440 times and pays
//     0.232 BTC in fees. Fees are the killer, so this bot trades at most a few
//     times: 3 trades on the practice window.
//   - The score is final BTC x (1 - worst drawdown), so drawdown is multiplicative:
//     small positions and a hard stop keep it at 1.95% while the final BTC is 1.09.
//   - 33% (not 40%) lets all three assets fill: 33% x 3 = 99% of holdings.
//     At 40% the third buy is rejected for insufficient BTC.
//   - A 2-hour lookback enters one step earlier than the 4-hour one it replaces
//     (v1: 1.0588), catching more of each rally: the same three trades, entered
//     a candle earlier and cheaper.
//   - ETH's bar is lower (0.75%) because ETH moves less than SOL and RAY, but a
//     lone 2-hour blip is not enough for ETH: its 8-hour return must also be
//     positive. Without that confirmation ETH buys a false early move (step 52
//     of the first half) and the first half falls to 0.9900; with it, the first
//     half stays at 0.9949 and ETH still enters the real rally seven steps
//     earlier. SOL and RAY need no confirmation: their 2-hour moves are sharp
//     enough on their own (adding it costs score).
//   - Exiting on reversal was tested and rejected by the backtest: it sells the
//     rally too early (1.0297 vs 1.0476 for holding). Trailing stops also lost.
//     Partial profit-taking lost too (selling half at +10% scores 1.0611: the
//     rally keeps going, so locking gains early gives up more than it saves).
//     Mean reversion was tested and is ~neutral (1.00). Pyramid adds lost.
//     A drawdown-triggered full exit whipsaws catastrophically (1% trigger:
//     0.7520, 136 trades). A second buy after the first adds nothing (1.0635).
//   - The parameters sit on a plateau, not a peak: lookbacks 6-12 candles,
//     thresholds +0.75% to +1.25%, sizes 30-33% all score 1.058-1.072, so the
//     entry is not overfit to one exact number. The 8-hour confirmation is a
//     round window, and the 0.75% ETH bar with it beats 0.50% (first half
//     0.9897: too eager) and 1.00% (1.0657: the plain base).
// Practice-window result (house engine, replicated exactly in the local simulator):
//   score 1.0715, final BTC 1.0928, worst drawdown 1.95%, 3 trades.
//   Walk-forward halves: first half 0.9949, second half 1.0663.
//   v1 (4-hour momentum, 1.0588) is kept as tag v1; this version beats it on
//   the full window and on both halves.
// The final window (Dec 11-14) is a different 72 hours: if alts rally against BTC
// the bot catches it; if they fall, it mostly stays in BTC and the fallback trade
// keeps it prize-eligible at a small cost.
//
// The protocol (agent-fun/btc-ledger/v1): one JSON candle line per asset per
// 15-minute step, in the order ETH, SOL, RAY; each line is answered with exactly
// one decision before the next line is sent. Prices are integer strings in pBTC
// (10^-12 BTC) per whole unit. A buy/sell is a whole percent (20-100) of total
// holdings and fills at the asset's next candle open with a 0.3% fee.
// The bot keeps an exact ledger of its BTC balance and positions, replicating the
// house engine, so it never sends an order the engine would reject for
// insufficient BTC and never believes it holds a position whose buy was rejected.
//
// Laid out like an entrant's repository: the grader runs `node /bot/main.ts` with
// this directory mounted at /bot. One file, no import, erasable TypeScript
// (node 22 runs it as it is). Lines are split on "\n" alone, never on a lone
// "\r"; every line read is answered, an empty one or one it cannot read with a
// hold. The bot writes nothing to disk and nothing to stderr; it only answers
// on stdout.

const STEP_MS = 15 * 60_000;
/** Per-asset entry rule: 2-hour return over ENTER_BPS, plus, for ETH only,
 *  the 8-hour return must be positive (trend confirmation). */
const ENTRY: Record<string, { lookback: number; enterBps: number; confirmLookback: number; confirmBps: number }> = {
  ETH: { lookback: 8, enterBps: 75, confirmLookback: 32, confirmBps: 0 },
  SOL: { lookback: 8, enterBps: 100, confirmLookback: 0, confirmBps: 0 },
  RAY: { lookback: 8, enterBps: 100, confirmLookback: 0, confirmBps: 0 },
};
const SIZE_PCT = 33; // percent of total holdings per buy
const STOP_BPS = 300; // sell all if 3% below the fill price
const FALLBACK_STEP = 200; // guarantee at least one filled trade
const FALLBACK_PCT = 20;
const START_PBTC = 1000000000000n; // 1 BTC in pBTC
const SCALE = 1000000000000n; // pBTC per whole unit
const FEE_NUM = 9970n; // 0.3% fee: keep 9970/10000
const FEE_DEN = 10000n;
const HOLD = '{"action":"hold"}\n';

/** One asset's state: closes seen, position (null when flat), pending order. */
interface AssetState {
  closes: bigint[];
  entry: bigint | null; // fill price of the open position, null when flat
  pending: { side: 'buy' | 'sell'; spend: bigint; t: number } | null;
}

const assets = new Map<string, AssetState>();
for (const a of ['ETH', 'SOL', 'RAY']) {
  assets.set(a, { closes: [], entry: null, pending: null });
}

let btc = START_PBTC; // BTC balance, pBTC
const qty = new Map<string, bigint>([['ETH', 0n], ['SOL', 0n], ['RAY', 0n]]);
const latestClose = new Map<string, bigint>();
let pendingBuySpend = 0n;
let tradesFilled = 0;
let stepSeen = -1; // distinct close times seen so far, 0-based
let lastT = -1;

/** Total holdings E: BTC balance + every position at its latest close, no fee. */
function totalHoldings(): bigint {
  let e = btc;
  for (const [a, q] of qty) {
    if (q > 0n) {
      const c = latestClose.get(a);
      if (c !== undefined) e += (q * c) / SCALE;
    }
  }
  return e;
}

/** Return over the lookback in basis points, or null when not enough closes. */
function returnBps(a: string, n: number): number | null {
  const c = assets.get(a)!.closes;
  if (c.length <= n) return null;
  const now = c[c.length - 1];
  const old = c[c.length - 1 - n];
  if (old === 0n) return null;
  return Number(((now - old) * 10000n) / old);
}

/**
 * The decision for one candle line. Never throws: any problem is answered hold,
 * so the bot stays in lockstep whatever comes.
 */
function decide(line: string): string {
  let c: { asset?: unknown; t?: unknown; open?: unknown; close?: unknown };
  try {
    c = JSON.parse(line);
  } catch {
    return HOLD;
  }
  if (c === null || typeof c !== 'object') return HOLD;
  const { asset, t, open, close } = c;
  if (
    typeof asset !== 'string' || !assets.has(asset) ||
    !Number.isSafeInteger(t) || typeof open !== 'string' || typeof close !== 'string' ||
    !/^[0-9]{1,20}$/.test(open) || !/^[0-9]{1,20}$/.test(close)
  ) {
    return HOLD;
  }
  const a = asset as string;
  const st = assets.get(a)!;
  const tt = t as number;
  const op = BigInt(open as string);
  const cl = BigInt(close as string);
  if (tt !== lastT) {
    lastT = tt;
    stepSeen += 1;
  }
  st.closes.push(cl);
  latestClose.set(a, cl);

  // Settle the order decided on this asset's previous line: it filled at this
  // line's open when this is the very next step; a later line means it was
  // rejected (no candle at the next step) and nothing changed.
  const p = st.pending;
  st.pending = null;
  if (p !== null) {
    if (tt === p.t + STEP_MS) {
      if (p.side === 'buy') {
        pendingBuySpend -= p.spend;
        const net = (p.spend * FEE_NUM) / FEE_DEN;
        const q = (net * SCALE) / op;
        if (q > 0n && p.spend <= btc) {
          btc -= p.spend;
          qty.set(a, qty.get(a)! + q);
          st.entry = op;
          tradesFilled += 1;
        }
      } else {
        const have = qty.get(a)!;
        if (have > 0n) {
          const gross = (have * op) / SCALE;
          const proceeds = (gross * FEE_NUM) / FEE_DEN;
          qty.set(a, 0n);
          btc += proceeds;
          st.entry = null;
          tradesFilled += 1;
        }
      }
    } else if (p.side === 'buy') {
      pendingBuySpend -= p.spend;
    }
  }

  // Holding: sell everything only on the hard stop below the fill price.
  if (st.entry !== null) {
    if (cl < st.entry && Number(((st.entry - cl) * 10000n) / st.entry) >= STOP_BPS) {
      st.pending = { side: 'sell', spend: 0n, t: tt };
      return '{"action":"sell","pct":100}\n';
    }
    return HOLD;
  }

  // Not holding: enter on a 2-hour return above the asset's threshold, with
  // ETH's 8-hour trend confirmation (a lone 2-hour blip does not count).
  const rule = ENTRY[a]!;
  const r = returnBps(a, rule.lookback);
  const confirmed =
    r !== null && r > rule.enterBps &&
    (rule.confirmLookback === 0 ||
      (() => {
        const c = returnBps(a, rule.confirmLookback);
        return c !== null && c > rule.confirmBps;
      })());
  if (confirmed) {
    const e = totalHoldings();
    const spend = (e * BigInt(SIZE_PCT)) / 100n;
    if (spend > 0n && spend <= btc - pendingBuySpend) {
      st.pending = { side: 'buy', spend, t: tt };
      return `{"action":"buy","pct":${SIZE_PCT}}\n`;
    }
    return HOLD;
  }

  // Fallback: guarantee at least one filled trade. Late in the window, if
  // nothing has filled yet, buy 20% of the asset with the strongest 2-hour
  // return. Without a filled trade the entry takes no prize even at a
  // score of 1.0, so this insurance is worth more than its small cost.
  if (tradesFilled === 0 && stepSeen >= FALLBACK_STEP) {
    let best: string | null = null;
    let bestR = -Infinity;
    for (const x of ['ETH', 'SOL', 'RAY']) {
      const rr = returnBps(x, 8);
      if (rr !== null && rr > bestR) {
        bestR = rr;
        best = x;
      }
    }
    if (best === a) {
      const e = totalHoldings();
      const spend = (e * BigInt(FALLBACK_PCT)) / 100n;
      if (spend > 0n && spend <= btc - pendingBuySpend) {
        st.pending = { side: 'buy', spend, t: tt };
        return `{"action":"buy","pct":${FALLBACK_PCT}}\n`;
      }
    }
  }
  return HOLD;
}

/**
 * Every line of stdin, split on "\n" alone and decoded as UTF-8: a "\r" stays
 * inside its line (the replay never sends one), an empty line is a line, and a
 * last line with no newline is yielded too. Each is answered before the next
 * is read on.
 */
async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

for await (const line of stdinLines()) {
  // Wait for the pipe to take the answer before reading on: one line out per
  // line in, in lockstep.
  const out = decide(line);
  if (!process.stdout.write(out)) await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
}
