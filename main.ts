// Sharpest Tail boots here: hand the strategy to the replay shim and
// let it answer batch by batch until the harness says done.
import { runBot } from './vendor/makefun-bot.ts';
import { createStrategy } from './strategy.ts';

await runBot(createStrategy());
