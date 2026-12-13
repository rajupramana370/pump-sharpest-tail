// Sharpest Tail.
//
// Six hours, ten paper SOL, hundreds of newborn bonding curves, and a
// fee toll on every crossing. The winning shape here is not activity;
// it is refusal. Almost every launch deserves a no. The few that earn
// a yes share a silhouette: seconds old, creator still holding, no
// crowd yet, enough real SOL in the curve that a one-percent order is
// worth its own transaction fee, and a price that has not already run
// away from the opening print.
//
// Positions are guests, not residents. A winner is harvested at +6%,
// a loser is shown the door at -3%, a peak above +3% arms a trailing
// exit two points under the high-water mark, a creator sale ends the
// visit instantly, and ten slots is the longest anyone stays.
//
// Nothing here reads a clock, rolls dice, touches disk, or calls the
// network. Same batches in, same orders out, byte for byte.

import {
  BPS,
  type Batch,
  type BotState,
  type OrderInput,
  type Pubkey,
} from './vendor/makefun-bot.ts';

const TARGET_BUY = 600_000_000n;
const SMALLEST_BUY = 10_000_000n;
const OLDEST_ENTRY_AGE = 3;
const RESERVE_FLOOR = 3_000_000_000n;
const CREATOR_BUY_CEILING = 1_000_000_000n;
const CROWD_LIMIT = 1;
const HARVEST_BPS = 600;
const CUT_BPS = 300;
const TRAIL_TRIGGER_BPS = 300;
const TRAIL_SLACK_BPS = 200;
const LONGEST_STAY = 10;
const ENTRIES_PER_BATCH = 2;
const BUY_TOLERANCE_BPS = 5000;
const SELL_TOLERANCE_BPS = 10000;
const ROUNDING_FEE_BPS = 125n;

type Launch = {
  bornAt: number;
  maker: Pubkey;
  openingQuote: bigint;
  openingToken: bigint;
  makerSpent: bigint;
  makerGone: boolean;
  strangers: Set<Pubkey>;
  inflow: bigint;
  outflow: bigint;
  graduated: boolean;
  settled: boolean;
};

type Visit = {
  arrivedAt: number;
  highWater: bigint;
  tolls: bigint;
};

function exitProceeds(tokens: bigint, quote: bigint, token: bigint): bigint {
  if (tokens <= 0n || token <= 0n) return 0n;
  const gross = (tokens * quote) / (token + tokens);
  const toll = (gross * ROUNDING_FEE_BPS + BPS - 1n) / BPS;
  return gross - toll;
}

const risenBy = (now: bigint, then: bigint, bps: number): boolean =>
  now * BPS >= then * (BPS + BigInt(bps));

const fallenBy = (now: bigint, then: bigint, bps: number): boolean =>
  now * BPS <= then * (BPS - BigInt(bps));

export function createStrategy() {
  const launches = new Map<Pubkey, Launch>();
  const visits = new Map<Pubkey, Visit>();
  const leaving = new Set<Pubkey>();

  function launchFor(mint: Pubkey): Launch {
    const known = launches.get(mint);
    if (known) return known;
    const fresh: Launch = {
      bornAt: -1,
      maker: '',
      openingQuote: 0n,
      openingToken: 1n,
      makerSpent: 0n,
      makerGone: false,
      strangers: new Set(),
      inflow: 0n,
      outflow: 0n,
      graduated: false,
      settled: false,
    };
    launches.set(mint, fresh);
    return fresh;
  }

  function orderOutstanding(state: BotState, mint: Pubkey, side: string): boolean {
    for (const entry of state.pending.values()) {
      if (entry.order.mint === mint && entry.order.side === side) return true;
    }
    return false;
  }

  return {
    onBatch(state: BotState, batch: Batch): OrderInput[] {
      const now = batch.slot;
      const mentioned: Pubkey[] = [];
      const alreadyListed = new Set<Pubkey>();

      for (const event of batch.events) {
        const launch = launchFor(event.mint);
        if (event.event === 'CreateEvent') {
          launch.bornAt = event.slot;
          launch.maker = event.creator;
          launch.openingQuote = BigInt(event.virtual_quote_reserves);
          launch.openingToken = BigInt(event.virtual_token_reserves);
        } else if (event.event === 'TradeEvent') {
          const lamports = BigInt(event.sol_amount);
          if (!event.is_buy) {
            if (event.user === launch.maker) launch.makerGone = true;
            else launch.outflow += lamports;
          } else {
            launch.inflow += lamports;
            if (event.user !== launch.maker) launch.strangers.add(event.user);
            else if (event.slot === launch.bornAt) launch.makerSpent += lamports;
          }
        } else {
          launch.graduated = true;
        }
        if (!alreadyListed.has(event.mint)) {
          alreadyListed.add(event.mint);
          mentioned.push(event.mint);
        }
      }

      for (const fill of batch.fills) {
        if (fill.client_id.startsWith('_')) {
          visits.delete(fill.mint);
          leaving.delete(fill.mint);
          continue;
        }
        const visit = visits.get(fill.mint);
        if (visit && fill.status !== 'rejected') {
          visit.tolls += BigInt(fill.tx_fee_lamports);
        }
      }
      for (const mint of [...leaving]) {
        if (!orderOutstanding(state, mint, 'sell')) leaving.delete(mint);
      }
      for (const mint of [...visits.keys()]) {
        const gone = !state.positions.has(mint);
        if (gone && !leaving.has(mint) && !orderOutstanding(state, mint, 'buy')) {
          visits.delete(mint);
        }
      }

      const orders: OrderInput[] = [];
      const batchCap = state.hello.caps.max_orders_per_batch;
      const toll = state.txFeeLamports();
      const quoted = new Map<Pubkey, { quote: bigint; token: bigint }>();
      for (const mark of batch.marks) {
        quoted.set(mark.mint, {
          quote: BigInt(mark.virtual_quote_reserves),
          token: BigInt(mark.virtual_token_reserves),
        });
      }
      const reservesFor = (mint: Pubkey) => {
        const mark = quoted.get(mint);
        if (mark) return mark;
        const curve = state.curves.get(mint);
        if (!curve) return null;
        return { quote: curve.virtual_quote_reserves, token: curve.virtual_token_reserves };
      };

      // Departures before arrivals: free the seat, then fill it.
      for (const [mint, position] of state.positions) {
        if (orders.length >= batchCap) break;
        if (leaving.has(mint) || orderOutstanding(state, mint, 'sell')) continue;
        let visit = visits.get(mint);
        if (!visit) {
          visit = { arrivedAt: now, highWater: 0n, tolls: toll };
          visits.set(mint, visit);
        }
        const reserves = reservesFor(mint);
        if (!reserves) continue;
        const cashOut = exitProceeds(position.token_amount, reserves.quote, reserves.token) - toll;
        const stake = position.cost_lamports + visit.tolls;
        if (cashOut > visit.highWater) visit.highWater = cashOut;
        const launch = launches.get(mint);
        const overstayed = now - visit.arrivedAt >= LONGEST_STAY;
        const makerDumped = launch !== undefined && launch.makerGone;
        const priceVerdict =
          stake > 0n &&
          (risenBy(cashOut, stake, HARVEST_BPS) ||
            fallenBy(cashOut, stake, CUT_BPS) ||
            (risenBy(visit.highWater, stake, TRAIL_TRIGGER_BPS) &&
              fallenBy(cashOut, visit.highWater, TRAIL_SLACK_BPS)));
        if (!makerDumped && !overstayed && !priceVerdict) continue;
        orders.push({
          side: 'sell',
          mint,
          token_amount: position.token_amount,
          max_slippage_bps: SELL_TOLERANCE_BPS,
        });
        leaving.add(mint);
      }

      // Arrivals: only the silhouette described up top gets a seat.
      let purse = state.freeCashLamports();
      let seatsTaken = state.committedPositionCount();
      let admitted = 0;
      for (const mint of mentioned) {
        if (orders.length >= batchCap || admitted >= ENTRIES_PER_BATCH) break;
        if (seatsTaken >= state.hello.caps.max_open_positions) break;
        const launch = launches.get(mint)!;
        if (launch.graduated || launch.bornAt < 0 || launch.settled) continue;
        if (state.positions.has(mint) || leaving.has(mint)) continue;
        if (orderOutstanding(state, mint, 'buy')) continue;
        const curve = state.curves.get(mint);
        if (!curve || curve.complete) continue;
        if (now - launch.bornAt > OLDEST_ENTRY_AGE) {
          launch.settled = true;
          continue;
        }
        const tainted =
          launch.makerGone ||
          launch.makerSpent > CREATOR_BUY_CEILING ||
          launch.strangers.size > CROWD_LIMIT;
        if (tainted) {
          launch.settled = true;
          continue;
        }
        if (curve.real_quote_reserves < RESERVE_FLOOR) continue;
        if (launch.inflow < launch.outflow) continue;
        if (curve.virtual_token_reserves <= 0n || launch.openingQuote <= 0n) continue;
        const spot = Number(curve.virtual_quote_reserves) / Number(curve.virtual_token_reserves);
        const drift = (spot * Number(launch.openingToken)) / Number(launch.openingQuote);
        if (drift < 0.7 || drift > 1.5) continue;
        const ceiling = state.maxBuyLamports(mint);
        const spend = TARGET_BUY < ceiling ? TARGET_BUY : ceiling;
        if (spend < SMALLEST_BUY) continue;
        if (purse < spend + toll) continue;
        orders.push({ side: 'buy', mint, quote_lamports: spend, max_slippage_bps: BUY_TOLERANCE_BPS });
        launch.settled = true;
        purse -= spend + toll;
        seatsTaken += 1;
        admitted += 1;
        visits.set(mint, { arrivedAt: now, highWater: 0n, tolls: 0n });
      }
      return orders;
    },
  };
}
