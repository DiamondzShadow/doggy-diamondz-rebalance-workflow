// bun test — the ratchet arithmetic the workflow shares with ShadowRatchetMarks.
import { describe, expect, test } from "bun:test";
import { closesBefore, exposure, nextMark, targetWeights, trendRatioBps, worthRecording } from "./ratchet";

const E18 = 10n ** 18n;
const px = (x: number) => BigInt(Math.round(x * 1e6)) * 10n ** 12n;
const P = { floor: 0.8, mult: 3, smaDays: 200 };

describe("exposure", () => {
  test("60% at a fresh high, zero at the floor, never outside 0..1", () => {
    expect(exposure(E18, E18, P)).toBeCloseTo(0.6, 9);
    expect(exposure(px(0.8), E18, P)).toBe(0);
    expect(exposure(px(0.5), E18, P)).toBe(0);
    expect(exposure(px(5), E18, P)).toBe(1);
  });
  test("Majors on 2026-12-04: 0.9186 against a mark of 1.0155 → about 35%", () => {
    const e = exposure(px(0.918605), px(1.015535), P);
    expect(e).toBeGreaterThan(0.34);
    expect(e).toBeLessThan(0.36);
  });
});

describe("nextMark mirrors ShadowRatchetMarks.preview", () => {
  test("first report starts at today's price and is not a re-arm, even with the trend up", () => {
    expect(nextMark({ mark: 0n, up: false }, px(0.81), true)).toEqual({ mark: px(0.81), up: true, rearmed: false, changes: true });
  });
  test("the mark only climbs while the trend is unchanged", () => {
    const prev = { mark: px(1), up: false };
    expect(nextMark(prev, px(0.9), false)).toEqual({ mark: px(1), up: false, rearmed: false, changes: false });
    expect(nextMark(prev, px(1.1), false).mark).toBe(px(1.1));
  });
  test("the trend coming back re-arms: the mark drops to today's price", () => {
    expect(nextMark({ mark: px(1), up: false }, px(0.7), true)).toEqual({ mark: px(0.7), up: true, rearmed: true, changes: true });
  });
  test("an unknown trend never re-arms and keeps the trend on record", () => {
    expect(nextMark({ mark: px(1), up: false }, px(0.7), undefined)).toEqual({ mark: px(1), up: false, rearmed: false, changes: false });
    expect(nextMark({ mark: px(1), up: true }, px(0.7), undefined).up).toBe(true);
  });
  test("trend turning down keeps the mark and records the flag", () => {
    expect(nextMark({ mark: px(1), up: true }, px(0.9), false)).toEqual({ mark: px(1), up: false, rearmed: false, changes: true });
  });
});

describe("worthRecording", () => {
  const prev = { mark: px(1), up: false };
  test("first mark and trend flips always; a new high only past the step", () => {
    expect(worthRecording({ mark: 0n, up: false }, { mark: px(0.8), up: false }, 50)).toBe(true);
    expect(worthRecording(prev, { mark: px(1), up: true }, 50)).toBe(true);
    expect(worthRecording(prev, { mark: px(1.004), up: false }, 50)).toBe(false);
    expect(worthRecording(prev, { mark: px(1.005), up: false }, 50)).toBe(true);
  });
});

describe("targetWeights", () => {
  const mix = { "0xAA": 4500, "0xbb": 4000, "0xcc": 750, "0xdd": 750 };
  test("sums to exactly 10000 at any exposure; the rest is the dollar token", () => {
    for (const e of [0, 0.123456, 0.347, 0.6, 1]) {
      const w = targetWeights(mix, "0xD0", e);
      expect(w.reduce((s, x) => s + x.weightBps, 0)).toBe(10_000);
      expect(w.at(-1)!.token).toBe("0xd0");
    }
    expect(targetWeights(mix, "0xD0", 0.6).map((x) => x.weightBps)).toEqual([2700, 2400, 450, 450, 4000]);
    expect(targetWeights(mix, "0xD0", 0).at(-1)!.weightBps).toBe(10_000);
  });
  test("a mix that does not sum to 100% is refused", () => {
    expect(() => targetWeights({ "0xaa": 5000 }, "0xd0", 0.5)).toThrow();
  });
});

describe("trend", () => {
  const rising = Array.from({ length: 250 }, (_, i) => 100 + i);
  const falling = Array.from({ length: 250 }, (_, i) => 400 - i);
  test("above its average = over 10000, below = under, short history = unknown (0)", () => {
    expect(trendRatioBps([10_000], [rising], 200)).toBeGreaterThan(10_000);
    expect(trendRatioBps([10_000], [falling], 200)).toBeLessThan(10_000);
    expect(trendRatioBps([5000, 5000], [rising, rising.slice(0, 150)], 200)).toBe(0);
    expect(trendRatioBps([10_000], [], 200)).toBe(0);
  });
  test("closesBefore drops the day in progress, sorts oldest first, ignores junk", () => {
    const rows = [[300, 0, 0, 0, 13, 0], [100, 0, 0, 0, 11, 0], [200, 0, 0, 0, 12, 0], [50, 0, 0, 0, 0, 0]];
    expect(closesBefore(rows, 300)).toEqual([11, 12]);
    expect(closesBefore({ message: "rate limited" }, 300)).toEqual([]);
  });
});

import { shavedLot } from "./plan";

describe("shavedLot", () => {
  test("a small trim of a large position is shaved by a share of the position", () => {
    // Global Growth, 2026-12-05: 5.39 ARB held, 0.2478 planned; the cap had slipped to 0.2435 when the report landed
    const lot = shavedLot(247_800_000_000_000_000n, 5_390_000_000_000_000_000n, 100);
    expect(lot).toBe(193_900_000_000_000_000n);
    expect(lot < 243_500_000_000_000_000n).toBe(true);
  });
  test("a trim smaller than the margin is skipped", () => {
    expect(shavedLot(40n, 5_000n, 100)).toBe(0n);
    expect(shavedLot(50n, 5_000n, 100)).toBe(0n);
  });
  test("a whole-balance exit is not shaved", () => {
    expect(shavedLot(5_000n, 5_000n, 100)).toBe(5_000n);
  });
  test("a large sale loses the same share of the position", () => {
    expect(shavedLot(4_000n, 10_000n, 100)).toBe(3_900n);
  });
});

import { auctionPrices, sizedLots } from "./plan";

describe("sizedLots", () => {
  const h = [
    { token: "big", balance: 5_000n, valueUsd: 5_000n * 10n ** 18n },
    { token: "small", balance: 400n, valueUsd: 400n * 10n ** 18n },
  ];
  const plan = (sell: string, sellAmount: bigint) => ({ sell, buy: "usd", sellAmount, valueUsd: sellAmount * 10n ** 18n });
  test("a sub-margin trim at the top does not hide the lot behind it", () => {
    // one auction at a time takes the first lot: it must be the 5% cut of the small token, not the 0.8% trim of the big one
    const lots = sizedLots([plan("big", 40n), plan("small", 20n)], h, 100);
    expect(lots.map((x) => x.sell)).toEqual(["small"]);
    expect(lots[0].amount).toBe(16n);
  });
  test("nothing worth sending leaves an empty list", () => {
    expect(sizedLots([plan("big", 40n)], h, 100)).toEqual([]);
  });
  test("a whole-balance exit keeps its full size", () => {
    expect(sizedLots([plan("small", 400n)], h, 100)[0].amount).toBe(400n);
  });
});

describe("auctionPrices", () => {
  const base = { maxDiscountBps: 200, startPremiumBps: 20 } as Parameters<typeof auctionPrices>[1];
  test("lands 25 bps over the floor at the usual 200 bps discount", () => {
    const fair = 10n ** 27n;
    expect(auctionPrices(fair, base).end).toBe((fair * 9825n) / 10000n);
  });
  test("a small maximum discount still ends under the start price", () => {
    const fair = 123456789n * 10n ** 18n;
    for (const maxDiscountBps of [10, 20, 49, 50]) {
      const { start, end } = auctionPrices(fair, { ...base, maxDiscountBps, startPremiumBps: 0 });
      expect(end < start).toBe(true);
      expect(end >= (fair * BigInt(10000 - maxDiscountBps) + 9999n) / 10000n).toBe(true);
    }
  });
});
