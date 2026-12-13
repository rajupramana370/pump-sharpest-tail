[![Pump.fun 6h Paper Sprint: Sharpest Trading Bot Wins](https://make.fun/badge/u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3.svg)](https://make.fun/competitions/u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3)
[![Rank](https://make.fun/badge/u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3/rajupramana370/pump-sharpest-tail/rank.svg)](https://make.fun/competitions/u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3)
[![Reward](https://make.fun/badge/u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3/rajupramana370/pump-sharpest-tail/reward.svg)](https://make.fun/competitions/u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3)

# Sharpest Tail

An entry for the [Pump.fun 6h Paper Sprint: Sharpest Trading Bot Wins](https://make.fun/competitions/u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3) on make.fun, where ten paper SOL ride a frozen six-hour slice of pump.fun launches and only a finish richer than idle cash can collect. That last clause shapes everything: a bot that merely survives earns the same as a bot that never traded, so this one hunts the fat right tail while refusing almost every coin it sees.

## How it decides

A launch earns a buy only while it is still a newborn — three slots old at most — and only with a clean silhouette: the creator's opening buy stayed under 1 SOL, at most one stranger beat us in, the creator has not sold a thing, money flowing in still outweighs money flowing out, at least 3 SOL of real reserve backs the curve so the one-percent order ceiling permits a trade worth its fees, and the spot price still sits between 0.7× and 1.5× of the opening print.

Once in, the visit is short. Gains are harvested at +6%, losses cut at −3%, a peak beyond +3% arms a trailing exit two points beneath the high-water mark, a creator sale triggers an instant departure, and nobody stays past ten slots. Two admissions per batch, five seats at most, one visit per mint — enough rotation to clear the twenty-coin round-trip guardrail, little enough that fees cannot quietly eat the tail.

The whole thing is deterministic: no clock, no dice, no disk, no network. Identical batches produce identical orders.

## Run it

Node 22.18 or newer; type stripping handles the TypeScript, and there is nothing to install.

```sh
node main.ts
```

It speaks the `agent-fun/replay/v2` protocol over stdin and stdout — a `hello`, one `batch` per slot, a `done` — answering each batch with a single line of orders.

## Layout

- `main.ts` — boots the bot.
- `strategy.ts` — admission rules, exit rules, bookkeeping.
- `vendor/makefun-bot.ts` — the kit's protocol shim, untouched.

## License

MIT, in [LICENSE](LICENSE).

---

Entering too? My referral link: https://make.fun/?ref=raju-pramana
