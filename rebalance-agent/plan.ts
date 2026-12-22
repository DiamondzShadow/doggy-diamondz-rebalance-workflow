// Copied from agent/src/plan.ts (pure TS, QuickJS-safe). Keep the two in sync.
// Pure auction planning. Mirrors ShadowBasket.openAuction's sizing so the plan is accepted
// on-chain: size = min(sell excess, buy deficit, maxAuctionBps × NAV); exiting components
// (target 0) are sold in full up to the size cap.

import type { Policy, Weight } from "./policy";

const BPS = 10_000n;

export interface Holding {
  token: string; // lower-case
  balance: bigint;
  valueUsd: bigint; // 1e18
}

export interface AuctionPlan {
  sell: string;
  buy: string;
  sellAmount: bigint;
  valueUsd: bigint; // 1e18
}

export function actualWeights(h: Holding[]): Weight[] {
  const nav = h.reduce((s, x) => s + x.valueUsd, 0n);
  if (nav === 0n) return h.map((x) => ({ token: x.token, weightBps: 0 }));
  return h.map((x) => ({ token: x.token, weightBps: Number((x.valueUsd * BPS) / nav) }));
}

/** Ordered list of auctions (largest first). The contract runs one at a time. */
export function planAuctions(h: Holding[], targets: Weight[], p: Policy): AuctionPlan[] {
  const nav = h.reduce((s, x) => s + x.valueUsd, 0n);
  if (nav === 0n) return [];
  const tgt = new Map(targets.map((w) => [w.token.toLowerCase(), BigInt(w.weightBps)]));
  const val = new Map(h.map((x) => [x.token, x]));
  const tokens = new Set([...val.keys(), ...tgt.keys()]);
  const over: { t: string; excess: bigint; exit: boolean }[] = [];
  const under: { t: string; deficit: bigint }[] = [];
  for (const t of tokens) {
    const v = val.get(t)?.valueUsd ?? 0n;
    const target = (nav * (tgt.get(t) ?? 0n)) / BPS;
    if (v > target) over.push({ t, excess: (tgt.get(t) ?? 0n) === 0n ? v : v - target, exit: (tgt.get(t) ?? 0n) === 0n });
    else if (v < target && (tgt.get(t) ?? 0n) > 0n) under.push({ t, deficit: target - v });
  }
  over.sort((a, b) => (b.excess > a.excess ? 1 : -1));
  under.sort((a, b) => (b.deficit > a.deficit ? 1 : -1));
  const cap = (nav * BigInt(p.maxAuctionBps)) / BPS;
  const plans: AuctionPlan[] = [];
  let i = 0;
  let j = 0;
  while (i < over.length && j < under.length) {
    const o = over[i];
    const u = under[j];
    const holding = val.get(o.t);
    if (!holding || holding.balance === 0n) {
      i++;
      continue;
    }
    let value = o.exit ? o.excess : (o.excess < u.deficit ? o.excess : u.deficit);
    if (value > cap) value = cap;
    if (value === 0n) break;
    const amount = value === holding.valueUsd ? holding.balance : (holding.balance * value) / holding.valueUsd;
    plans.push({ sell: o.t, buy: u.t, sellAmount: amount, valueUsd: value });
    o.excess -= value;
    u.deficit -= value;
    if (o.excess <= 0n) i++;
    if (u.deficit <= 0n) j++;
  }
  return plans;
}

/** Auction prices from the on-chain fair price: start above, end just above the contract floor. */
export function auctionPrices(fair: bigint, p: Policy): { start: bigint; end: bigint } {
  const start = (fair * (BPS + BigInt(p.startPremiumBps))) / BPS;
  // floor = ceil(fair × (BPS − maxDiscount) / BPS); land 25 bps above it: in a fast market the oracle moves more
  // than 5 bps before a report lands. With a maximum discount under 50 bps the margin is half of it, so the end
  // price always stays under fair (and so under the start price).
  const margin = BigInt(Math.min(25, Math.floor(p.maxDiscountBps / 2)));
  const end = (fair * (BPS - BigInt(p.maxDiscountBps) + margin) + BPS - 1n) / BPS;
  return { start, end };
}

/** Size of the lot to put in a report, shaved so a price tick before it lands cannot push it over the on-chain cap.
 *  The cap is the token's excess over target, and a 0.1% move in the token's price moves that excess by 0.1% of the
 *  whole position. So the shave is a share of the position (the balance), which keeps a small trim of a large
 *  position as safe as a large sale. A lot that sells the whole balance (a token on its way out) is not shaved: it
 *  cannot exceed its excess, and shaving it would leave dust. Returns 0 when the trim is smaller than the shave:
 *  that lot is within noise and is left for a later run. */
/** The planned lots that are worth sending, each with its shaved size (see shavedLot), in plan order. A lot
 *  within the size margin is dropped HERE, before any is chosen: on a basket that runs one auction at a time the
 *  first plan is the only one considered, so a sub-margin trim at the top would otherwise hide every lot behind it. */
export function sizedLots(plans: AuctionPlan[], h: Holding[], haircutBps: number): (AuctionPlan & { amount: bigint })[] {
  const out: (AuctionPlan & { amount: bigint })[] = [];
  for (const x of plans) {
    const balance = h.find((y) => y.token === x.sell)?.balance ?? x.sellAmount;
    const amount = shavedLot(x.sellAmount, balance, haircutBps);
    if (amount > 0n) out.push({ ...x, amount });
  }
  return out;
}

export function shavedLot(sellAmount: bigint, balance: bigint, haircutBps: number): bigint {
  if (sellAmount >= balance) return sellAmount;
  const shaved = sellAmount - (balance * BigInt(haircutBps)) / 10_000n;
  return shaved > 0n ? shaved : 0n;
}

/** The lots worth an auction: a lot under `minLotUsd` (its value after the shave) costs more to open and to fill in
 *  gas than it moves (G2, 12-18: a $4 basket opened auctions down to $0.0002 of LINK, which no route can quote).
 *  Such a trim is left as drift. */
export function worthSending<T extends { valueUsd: bigint; sellAmount: bigint; amount: bigint }>(plans: T[], minLotUsd: number): T[] {
  const min = BigInt(Math.round(minLotUsd * 1e6)) * 10n ** 12n; // 1e18 dollars
  return plans.filter((x) => (x.sellAmount > 0n ? (x.valueUsd * x.amount) / x.sellAmount : 0n) >= min);
}

/** Phase 0 (owner 12-19): is the basket worth less than `minNavUsd` (1e18-dollar holdings)? Then no routine reshuffle
 *  can be filled for more than its gas, and only the ratchet's cuts into dollars are sent. 0 turns it off. */
export function belowNavFloor(holdings: { valueUsd: bigint }[], minNavUsd: number): boolean {
  return holdings.reduce((a, h) => a + h.valueUsd, 0n) < BigInt(Math.round(minNavUsd * 1e6)) * 10n ** 12n;
}
