[![Pump.fun 6h Paper Sprint: Sharpest Trading Bot Wins](https://make.fun/badge/u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3.svg)](https://make.fun/competitions/u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3)
[![Rank](https://make.fun/badge/u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3/rajupramana370/pump-sharpest-tail/rank.svg)](https://make.fun/competitions/u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3)
[![Reward](https://make.fun/badge/u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3/rajupramana370/pump-sharpest-tail/reward.svg)](https://make.fun/competitions/u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3)

# Sharpest Tail — Pump.fun 6h Paper Sprint

A paper-trading bot for the [Pump.fun 6h Paper Sprint: Sharpest Trading Bot Wins](https://make.fun/competitions/u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3) competition on make.fun. It trades 10 SOL of paper money on a six-hour pump.fun replay, ranked by net PnL, and only a finish above holding cash can take a paid place — so it is built for the right tail, not for a smooth equity curve.

## Strategy

Chasing rises, buying dips, and spraying small slices at every launch all bleed fees on these curves. The least-bad entry is a selective fresh launch: this bot only buys a coin in its first three slots, and only when the launch still looks honest — the creator bought at most 1 SOL, at most one other wallet bought in first, the creator has not sold, buys outweigh sells so far, at least 4 SOL of real reserve is in the curve (so the 1% order cap allows a buy worth the fees), and the price is still within 0.7×–1.5× of the create price.

Exits are fast and asymmetric: bank +6%, cut at −3%, a trailing stop that arms at +3% and gives back 2% from the peak, a hard ten-slot maximum hold so capital keeps rotating, and an immediate exit the moment the creator sells. One entry per mint, at most two new entries per batch, at most five open positions — enough distinct coins to clear the 20-coin round-trip guardrail with room to spare, few enough that fees do not eat the tail.

Fully deterministic: no clock, no randomness, no network, no files outside the repo. Two runs on the same data produce byte-identical action logs.

## Run it

Requires Node 22.18 or later (Node strips the TypeScript types; nothing to install).

```sh
node main.ts
```

The bot speaks the `agent-fun/replay/v2` protocol on stdin/stdout: the harness sends `hello`, then one `batch` per slot, then `done`, and the bot answers each batch with one reply line of orders.

## Files

- `main.ts` — entrypoint: starts the bot.
- `strategy.ts` — the whole strategy (entry filter, exits, position tracking).
- `vendor/makefun-bot.ts` — the kit's replay-protocol shim, vendored unchanged.

## License

MIT — see [LICENSE](LICENSE).

---

Built for the make.fun competition above. If you enter too, use my referral link: https://make.fun/?ref=raju-pramana
