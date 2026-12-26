# Washout Rider — Solana 1H Dip Buyer

[![Competition](https://make.fun/badge/u-bryanphan-solana-1h-bar-paper-00ada55c.svg)](https://make.fun/c/u-bryanphan-solana-1h-bar-paper-00ada55c)
[![Rank](https://make.fun/badge/u-bryanphan-solana-1h-bar-paper-00ada55c/mojizaizai/washout-rider-solana-1h/rank.svg)](https://make.fun/c/u-bryanphan-solana-1h-bar-paper-00ada55c)
[![Reward](https://make.fun/badge/u-bryanphan-solana-1h-bar-paper-00ada55c/mojizaizai/washout-rider-solana-1h/reward.svg)](https://make.fun/c/u-bryanphan-solana-1h-bar-paper-00ada55c)

A deterministic mean-reversion trading bot for the make.fun `solana-bars-1h`
hourly-bar replay, entered in [this competition](https://make.fun/c/u-bryanphan-solana-1h-bar-paper-00ada55c).

## Strategy

Hourly Solana-ecosystem tokens overshoot on the way down and snap back. The bot
only buys a symbol that has fallen well below its own 36-bar EMA, provided
the last 6 bars are no longer in free fall and the 24-bar move is not a crash.
It harvests a modest bounce, cuts a dip that keeps falling, and never holds a
position longer than 18 bars, so capital recycles instead of riding a
downtrend. At most 4 positions of about 20% of equity each, long only,
no leverage. If no dip triggers for a long stretch the dip bar lowers step by
step, and late in a short window it makes small round trips so the
minimum-trade guardrail is met without betting the account on it.

The bot is fully deterministic: no network, no clock, no randomness. The same
bars always produce the same orders.

## Run it

`main.ts` speaks the `agent-fun/bars-replay/v1` line protocol on stdin/stdout
through the vendored SDK in `vendor/makefun-bars.ts`. Grade it locally with the
competition kit:

```
node cli/makefun.mjs grade-local --kit . --bot <this repository> --driver process --worktree
```
