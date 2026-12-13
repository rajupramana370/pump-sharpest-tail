// Sharpest Tail — entrypoint.
// The grader runs `node main.ts`; the strategy answers one order list
// per replay batch through the vendored protocol shim.
import { runBot } from './vendor/makefun-bot.ts';
import { createStrategy } from './strategy.ts';

await runBot(createStrategy());
