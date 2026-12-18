// Pure helpers shared by main.ts and main.test.ts (main.ts may not export functions with parameters — javy).
import { parseAbiParameters } from "viem";

// Must match ShadowRebalanceReceiver.Report exactly (field order and types).
export const REPORT_ABI = parseAbiParameters(
  "(uint64 requestedAt, address basket, bool doStart, address[] tokens, uint256[] weightsBps, uint64 ttl, uint16 maxDiscountBps, uint16 maxAuctionBps, bool doOpen, address sell, address buy, uint256 sellAmount, uint256 startPrice, uint256 endPrice, uint64 duration)",
);

// Must match ShadowRatchetMarks.Report exactly. The share price is not in it: the contract reads that itself.
export const MARK_ABI = parseAbiParameters("(uint64 requestedAt, address basket, bool up)");

/** Median weights rarely sum to exactly 10000: round, then put the remainder on the largest weight. */
export function normalise(raw: number[]): number[] {
  const w = raw.map((x) => Math.max(0, Math.round(x)));
  const sum = w.reduce((s, x) => s + x, 0);
  if (sum === 0) return w;
  const scaled = w.map((x) => Math.floor((x * 10_000) / sum));
  const rest = 10_000 - scaled.reduce((s, x) => s + x, 0);
  let k = 0;
  scaled.forEach((x, i) => (x > scaled[k] ? (k = i) : 0));
  scaled[k] += rest;
  return scaled;
}
