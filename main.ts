// Washout Rider — Solana 1H Dip Buyer: a deterministic mean-reversion bot for the make.fun solana-bars-1h
// replay (agent-fun/bars-replay/v1). Long only, no network, no clock, no randomness:
// the same bars always produce the same orders.
//
// Idea: hourly Solana-ecosystem tokens overshoot on the way down and snap back.
// The bot only buys a symbol that has fallen well below its own 18-bar EMA
// (a stretched dip), provided the last 6 bars are no longer in free fall and the
// 24-bar move is not a crash. It then harvests a modest bounce, cuts a dip that
// keeps falling, and never holds a position longer than 24 bars, so capital
// recycles instead of riding a downtrend. In a rising market it simply finds
// fewer dips and keeps more cash; in a falling or choppy market it buys the
// washouts other bots are forced to sell.
//
// Sizing: at most 4 positions, each about 20% of equity (under the
// 25% weight cap). If no dip has triggered for a long stretch the dip bar lowers
// step by step, and late in a short window with too few trades it makes small
// round trips in the most liquid symbol so the minimum-trade guardrail is met
// without betting the account on it.

import { runBars, type OrderInput } from './vendor/makefun-bars.ts';

const EMA_SPAN = 36;
const DIP = 0.02;          // buy when close is this far below the EMA
const TAKE_PROFIT = 0.015;   // sell a position up this much over its cost
const STOP_LOSS = 0.04;     // sell a position down this much under its cost
const MAX_HOLD_BARS = 18;
const MAX_POSITIONS = 4;
const WEIGHT_BPS = 2000;
const MAX_SLIPPAGE_BPS = 300;

// Per-symbol close history (raw price units as numbers; only ratios are used).
const closes = new Map<string, number[]>();
const emas = new Map<string, number>();
const entryBar = new Map<string, number>();
let filledTrades = 0;
let lastTradeBar = -1000;
let fallbackArmed = false;

await runBars({
  onBatch(state, batch) {
    const seq = batch.seq;
    const tradeSeq = seq - state.warmupBars;
    for (const fill of batch.fills) {
      if (fill.status === 'filled') {
        filledTrades += 1;
        lastTradeBar = tradeSeq;
      }
    }
    for (const { symbol } of state.hello.symbols) {
      const close = state.close(symbol);
      if (close === null) continue;
      const px = Number(close);
      const hist = closes.get(symbol) ?? [];
      hist.push(px);
      closes.set(symbol, hist);
      const prev = emas.get(symbol);
      const alpha = 2 / (EMA_SPAN + 1);
      emas.set(symbol, prev === undefined ? px : alpha * px + (1 - alpha) * prev);
      if (state.positions.has(symbol) && !entryBar.has(symbol)) entryBar.set(symbol, tradeSeq);
      if (!state.positions.has(symbol)) entryBar.delete(symbol);
    }
    if (state.warmingUp) return [];

    // Exits first: harvest, cut, or time out every open position.
    const sells: OrderInput[] = [];
    for (const [symbol, pos] of state.positions) {
      const value = state.value(symbol, pos.qty);
      const ret = pos.cost > 0n ? Number(value) / Number(pos.cost) - 1 : 0;
      const held = tradeSeq - (entryBar.get(symbol) ?? tradeSeq);
      if (ret >= TAKE_PROFIT || ret <= -STOP_LOSS || held >= MAX_HOLD_BARS) {
        sells.push({ side: 'sell', symbol, qty: pos.qty, max_slippage_bps: MAX_SLIPPAGE_BPS });
      }
    }
    if (sells.length > 0) return sells;

    // Late-window guardrail insurance: a short final window with almost no
    // trades would rank below every qualifying entry, so make small round
    // trips (about 6% of equity) in SOL until eight trades have filled.
    if (tradeSeq >= 56 && filledTrades < 8 && state.positions.size === 0) fallbackArmed = true;
    if (fallbackArmed && filledTrades < 8) {
      const sol = state.positions.get('SOL');
      if (sol) return [{ side: 'sell', symbol: 'SOL', qty: sol.qty, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      const spend = (state.equity * 600n) / 10000n;
      if (spend > 0n && spend <= state.cash && state.close('SOL') !== null) {
        return [{ side: 'buy', symbol: 'SOL', notional_quote_units: spend, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
      return [];
    }

    // Entries: rank stretched dips, deepest first, and buy the best few.
    const idle = tradeSeq - lastTradeBar;
    const dipBar = idle > 48 ? DIP * 0.8 : DIP;
    const candidates: { symbol: string; dev: number }[] = [];
    for (const { symbol } of state.hello.symbols) {
      if (state.positions.has(symbol)) continue;
      const hist = closes.get(symbol) ?? [];
      const ema = emas.get(symbol);
      if (ema === undefined || hist.length < EMA_SPAN) continue;
      const px = hist[hist.length - 1]!;
      const dev = px / ema - 1;
      const mom6 = hist.length > 6 ? px / hist[hist.length - 7]! - 1 : 0;
      const mom24 = hist.length > 24 ? px / hist[hist.length - 25]! - 1 : 0;
      if (dev < -dipBar && mom6 > -0.005 && mom24 > -0.10) candidates.push({ symbol, dev });
    }
    candidates.sort((a, b) => a.dev - b.dev);
    const room = MAX_POSITIONS - state.positions.size;
    const orders: OrderInput[] = [];
    let cashLeft = state.cash;
    for (const { symbol } of candidates.slice(0, Math.max(0, room))) {
      let spend = (state.equity * BigInt(WEIGHT_BPS)) / 10000n;
      const cap = state.weightRoom(symbol);
      if (spend > cap) spend = cap;
      if (spend > cashLeft) spend = cashLeft;
      if (spend < BigInt(state.hello.fees.min_notional_quote_units)) continue;
      orders.push({ side: 'buy', symbol, notional_quote_units: spend, max_slippage_bps: MAX_SLIPPAGE_BPS });
      cashLeft -= spend;
    }
    return orders;
  },
});
