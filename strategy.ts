// Sharpest Tail — a selective fresh-launch bot for a six-hour
// pump.fun paper replay ranked by net PnL, where only a finish above
// holding cash can take a paid place.
//
// The economics of these curves are brutal: protocol plus creator fees
// take roughly 1.25% on each side, the order cap is 1% of a coin's real
// SOL reserve, and most launches die within slots. Spraying every
// launch, chasing vertical moves, and averaging down all bleed fees.
// So this bot is picky and quick:
//
//   Entry — only in a coin's first few slots, only while the launch
//   still looks honest: the creator's own first buy is at most 1 SOL,
//   at most one other wallet is in ahead of us, the creator has not
//   sold, buys so far outweigh sells, at least 3 SOL of real reserve
//   sits in the curve (so the 1% cap permits a buy worth the fees —
//   the dev window showed smaller trades drowning in tx fees, while
//   a 4 SOL floor starved the 20-coin round-trip guardrail), and
//   the price is still within 0.7x–1.5x of the create price.
//
//   Exit — bank +6%, cut at -3%, trail from a +3% peak giving back
//   2%, leave immediately if the creator sells, and never hold past
//   ten slots, so capital keeps rotating into fresh launches and the
//   20-coin round-trip guardrail is cleared many times over.
//
// One entry per mint, at most two new entries per batch, at most five
// open positions. Fully deterministic: no clock, no randomness, no
// network, no files — two runs on the same batches order identically.

import {
  BPS,
  type Batch,
  type BotState,
  type OrderInput,
  type Pubkey,
} from './vendor/makefun-bot.ts';

const STAKE = 600_000_000n; // 0.6 SOL target stake, capped by the 1% rule
const MIN_BUY = 10_000_000n; // 0.01 SOL, the guardrail's round-trip floor
const MAX_AGE_SLOTS = 3;
const MIN_REAL_RESERVE = 3_000_000_000n;
const MAX_DEV_BUY = 1_000_000_000n;
const MAX_EARLY_BUYERS = 1;
const TAKE_PROFIT_BPS = 600;
const STOP_LOSS_BPS = 300;
const TRAIL_ARM_BPS = 300;
const TRAIL_GIVEBACK_BPS = 200;
const MAX_HOLD_SLOTS = 10;
const MAX_NEW_PER_BATCH = 2;
const BUY_SLIPPAGE_BPS = 5000;
const SELL_SLIPPAGE_BPS = 10000;
const CURVE_FEE_BPS = 125n;

interface Coin {
  createdSlot: number;
  creator: Pubkey;
  createVirtualQuote: bigint;
  createVirtualToken: bigint;
  devBuy: bigint;
  devSold: boolean;
  earlyBuyers: Set<Pubkey>;
  bought: bigint;
  sold: bigint;
  complete: boolean;
  decided: boolean;
}

interface Held {
  openedSlot: number;
  peakValue: bigint;
  feesPaid: bigint;
}

/** Lamports a sale of `tokens` into reserves (vq, vt) returns after fees. */
function liquidationValue(tokens: bigint, vq: bigint, vt: bigint): bigint {
  if (tokens <= 0n || vt <= 0n) return 0n;
  const gross = (tokens * vq) / (vt + tokens);
  return gross - (gross * CURVE_FEE_BPS + BPS - 1n) / BPS;
}

function atLeastAbove(value: bigint, basis: bigint, bps: number): boolean {
  return value * BPS >= basis * (BPS + BigInt(bps));
}

function atLeastBelow(value: bigint, basis: bigint, bps: number): boolean {
  return value * BPS <= basis * (BPS - BigInt(bps));
}

export function createStrategy() {
  const coins = new Map<Pubkey, Coin>();
  const held = new Map<Pubkey, Held>();
  const selling = new Set<Pubkey>();

  const coinOf = (mint: Pubkey): Coin => {
    let coin = coins.get(mint);
    if (coin === undefined) {
      coin = {
        createdSlot: -1,
        creator: '',
        createVirtualQuote: 0n,
        createVirtualToken: 1n,
        devBuy: 0n,
        devSold: false,
        earlyBuyers: new Set(),
        bought: 0n,
        sold: 0n,
        complete: false,
        decided: false,
      };
      coins.set(mint, coin);
    }
    return coin;
  };

  const pending = (state: BotState, mint: Pubkey, side: string): boolean => {
    for (const order of state.pending.values()) {
      if (order.order.mint === mint && order.order.side === side) return true;
    }
    return false;
  };

  return {
    onBatch(state: BotState, batch: Batch): OrderInput[] {
      const slot = batch.slot;
      const touched: Pubkey[] = [];
      const seen = new Set<Pubkey>();

      for (const event of batch.events) {
        const coin = coinOf(event.mint);
        if (event.event === 'CreateEvent') {
          coin.createdSlot = event.slot;
          coin.creator = event.creator;
          coin.createVirtualQuote = BigInt(event.virtual_quote_reserves);
          coin.createVirtualToken = BigInt(event.virtual_token_reserves);
        } else if (event.event === 'TradeEvent') {
          const amount = BigInt(event.sol_amount);
          if (event.is_buy) {
            coin.bought += amount;
            if (event.user === coin.creator) {
              if (event.slot === coin.createdSlot) coin.devBuy += amount;
            } else {
              coin.earlyBuyers.add(event.user);
            }
          } else if (event.user === coin.creator) {
            coin.devSold = true;
          } else {
            coin.sold += amount;
          }
        } else {
          coin.complete = true;
        }
        if (!seen.has(event.mint)) {
          seen.add(event.mint);
          touched.push(event.mint);
        }
      }

      for (const fill of batch.fills) {
        if (fill.client_id.startsWith('_')) {
          held.delete(fill.mint);
          selling.delete(fill.mint);
          continue;
        }
        const position = held.get(fill.mint);
        if (position !== undefined && fill.status !== 'rejected') {
          position.feesPaid += BigInt(fill.tx_fee_lamports);
        }
      }
      for (const mint of [...selling]) {
        if (!pending(state, mint, 'sell')) selling.delete(mint);
      }
      for (const mint of [...held.keys()]) {
        if (!state.positions.has(mint) && !selling.has(mint) && !pending(state, mint, 'buy')) {
          held.delete(mint);
        }
      }

      const orders: OrderInput[] = [];
      const orderCap = state.hello.caps.max_orders_per_batch;
      const txFee = state.txFeeLamports();
      const marks = new Map<Pubkey, { vq: bigint; vt: bigint }>();
      for (const mark of batch.marks) {
        marks.set(mark.mint, {
          vq: BigInt(mark.virtual_quote_reserves),
          vt: BigInt(mark.virtual_token_reserves),
        });
      }
      const reservesOf = (mint: Pubkey) => {
        const mark = marks.get(mint);
        if (mark !== undefined) return mark;
        const curve = state.curves.get(mint);
        if (curve === undefined) return null;
        return { vq: curve.virtual_quote_reserves, vt: curve.virtual_token_reserves };
      };

      // Exits first: bank the tail, cut losers, never sit through a dev dump.
      for (const [mint, position] of state.positions) {
        if (orders.length >= orderCap) break;
        if (selling.has(mint) || pending(state, mint, 'sell')) continue;
        let record = held.get(mint);
        if (record === undefined) {
          record = { openedSlot: slot, peakValue: 0n, feesPaid: txFee };
          held.set(mint, record);
        }
        const reserves = reservesOf(mint);
        if (reserves === null) continue;
        const value = liquidationValue(position.token_amount, reserves.vq, reserves.vt) - txFee;
        const basis = position.cost_lamports + record.feesPaid;
        if (value > record.peakValue) record.peakValue = value;
        const coin = coins.get(mint);
        const shouldSell =
          (coin !== undefined && coin.devSold) ||
          slot - record.openedSlot >= MAX_HOLD_SLOTS ||
          (basis > 0n &&
            (atLeastAbove(value, basis, TAKE_PROFIT_BPS) ||
              atLeastBelow(value, basis, STOP_LOSS_BPS) ||
              (atLeastAbove(record.peakValue, basis, TRAIL_ARM_BPS) &&
                atLeastBelow(value, record.peakValue, TRAIL_GIVEBACK_BPS))));
        if (!shouldSell) continue;
        orders.push({
          side: 'sell',
          mint,
          token_amount: position.token_amount,
          max_slippage_bps: SELL_SLIPPAGE_BPS,
        });
        selling.add(mint);
      }

      // Entries: fresh, honest-looking launches only.
      let freeCash = state.freeCashLamports();
      let openCount = state.committedPositionCount();
      let entered = 0;
      for (const mint of touched) {
        if (orders.length >= orderCap || entered >= MAX_NEW_PER_BATCH) break;
        if (openCount >= state.hello.caps.max_open_positions) break;
        const coin = coins.get(mint)!;
        if (coin.complete || coin.createdSlot < 0 || coin.decided) continue;
        if (state.positions.has(mint) || selling.has(mint) || pending(state, mint, 'buy')) continue;
        const curve = state.curves.get(mint);
        if (curve === undefined || curve.complete) continue;
        if (slot - coin.createdSlot > MAX_AGE_SLOTS) {
          coin.decided = true;
          continue;
        }
        if (coin.devSold || coin.devBuy > MAX_DEV_BUY || coin.earlyBuyers.size > MAX_EARLY_BUYERS) {
          coin.decided = true;
          continue;
        }
        if (curve.real_quote_reserves < MIN_REAL_RESERVE) continue;
        if (coin.bought < coin.sold) continue;
        if (curve.virtual_token_reserves <= 0n || coin.createVirtualQuote <= 0n) continue;
        const priceNow = Number(curve.virtual_quote_reserves) / Number(curve.virtual_token_reserves);
        const runup = (priceNow * Number(coin.createVirtualToken)) / Number(coin.createVirtualQuote);
        if (runup < 0.7 || runup > 1.5) continue;
        const cap = state.maxBuyLamports(mint);
        const amount = STAKE < cap ? STAKE : cap;
        if (amount < MIN_BUY) continue;
        if (freeCash < amount + txFee) continue;
        orders.push({ side: 'buy', mint, quote_lamports: amount, max_slippage_bps: BUY_SLIPPAGE_BPS });
        coin.decided = true;
        freeCash -= amount + txFee;
        openCount += 1;
        entered += 1;
        held.set(mint, { openedSlot: slot, peakValue: 0n, feesPaid: 0n });
      }
      return orders;
    },
  };
}
