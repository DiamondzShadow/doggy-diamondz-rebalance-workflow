// The re-armed ratchet, as pure arithmetic for the CRE workflow. Same rule as agent/src/ratchet.ts (keep in sync):
//
//     floor     = FLOOR x the best share price since the last re-arm (the "mark")
//     exposure  = MULT x (share price - floor) / share price, kept in 0..1
//     re-arm    = when the basket's own mix closes back above its long average, the mark resets to today's price
//
// A workflow remembers nothing between runs, so the mark and the last trend live on-chain in ShadowRatchetMarks.
// `nextMark` mirrors that contract's `preview` exactly: the workflow uses it to know the mark the contract will
// hold after its report, and so the exposure to rebalance to in the same run.

import { normalise } from "./report";
import type { Weight } from "./policy";

export interface RatchetParams {
  floor: number; // 0..1, share of the mark that is defended
  mult: number; // how hard exposure reacts to the cushion above the floor
  smaDays: number; // length of the average that defines "the trend is back"
}

export interface MarkState {
  mark: bigint; // USD 1e18 per share; 0 = never recorded
  up: boolean;
}

export function exposure(price: bigint, mark: bigint, p: RatchetParams): number {
  if (price <= 0n || mark <= 0n) return 0;
  const sp = Number(price) / 1e18;
  const m = Number(mark) / 1e18;
  return Math.max(0, Math.min(1, (p.mult * (sp - p.floor * m)) / sp));
}

/** `up` undefined = the price history was not available: never re-arm on a guess, keep the trend on record. */
export function nextMark(prev: MarkState, price: bigint, up: boolean | undefined): MarkState & { rearmed: boolean; changes: boolean } {
  const upNext = up ?? prev.up;
  const rearmed = prev.mark !== 0n && up === true && !prev.up;
  const mark = prev.mark === 0n || rearmed || price > prev.mark ? price : prev.mark;
  return { mark, up: upNext, rearmed, changes: mark !== prev.mark || upNext !== prev.up };
}

/** Is the change worth a transaction? A first mark and a trend flip always are; a new high only past `stepBps`. */
export function worthRecording(prev: MarkState, next: MarkState, stepBps: number): boolean {
  if (prev.mark === 0n || next.up !== prev.up) return true;
  return next.mark > prev.mark && (next.mark - prev.mark) * 10_000n >= prev.mark * BigInt(stepBps);
}

/** Target weights for an exposure: the risky mix scaled down, the rest in the dollar token. Sums to exactly 10000. */
export function targetWeights(riskyBps: Record<string, number>, dollar: string, expo: number): Weight[] {
  const d = dollar.toLowerCase();
  const risky = Object.entries(riskyBps)
    .map(([t, w]) => [t.toLowerCase(), w] as const)
    .filter(([t, w]) => t !== d && w > 0);
  const total = risky.reduce((s, [, w]) => s + w, 0);
  if (total !== 10_000) throw new Error(`risky mix must sum to 10000, got ${total}`);
  const e = Math.max(0, Math.min(1, expo));
  const out = normalise([...risky.map(([, w]) => w * e), 10_000 * (1 - e)]);
  return [...risky.map(([t], i) => ({ token: t, weightBps: out[i] })), { token: d, weightBps: out[risky.length] }];
}

/**
 * The mix against its own average: 10000 = exactly on it, above = trend up. `series[i]` are daily closes for
 * `weightsBps[i]`, oldest first. Returns 0 when any series is shorter than `smaDays` (unknown: do not guess).
 */
export function trendRatioBps(weightsBps: number[], series: number[][], smaDays: number): number {
  if (!weightsBps.length || weightsBps.length !== series.length) return 0;
  const n = Math.min(...series.map((s) => s.length));
  if (n < smaDays) return 0;
  let sum = 0;
  let last = 0;
  for (let i = n - smaDays; i < n; i++) {
    let v = 0;
    weightsBps.forEach((w, k) => {
      const s = series[k];
      const off = s.length - n;
      v += (w / 10_000) * (s[off + i] / s[off + n - smaDays]);
    });
    sum += v;
    last = v;
  }
  const avg = sum / smaDays;
  return avg > 0 ? Math.round((last / avg) * 10_000) : 0;
}

/** Daily closes, oldest first, from Coinbase Exchange candles `[time, low, high, open, close, volume]`, leaving
 *  out the day still in progress (`dayStart` = today's 00:00 UTC, seconds) so every node sees the same series. */
export function closesBefore(rows: unknown, dayStart: number): number[] {
  if (!Array.isArray(rows)) return [];
  return (rows as number[][])
    .filter((c) => Array.isArray(c) && c[0] < dayStart && c[4] > 0)
    .sort((a, b) => a[0] - b[0])
    .map((c) => c[4]);
}
