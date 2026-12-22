// bun test — which planned lots get an auction (the $1 minimum).
import { expect, test } from "bun:test";
import { worthSending } from "./plan";

const E18 = 10n ** 18n;
const lot = (usd: number, amount = 1_000n, sellAmount = 1_000n) => ({ sell: "a", buy: "b", sellAmount, amount, valueUsd: BigInt(Math.round(usd * 1e6)) * 10n ** 12n });

test("G2's dust lots get no auction; a $1 lot and up does", () => {
  const plans = [lot(0.0756), lot(0.0002), lot(1), lot(25)];
  expect(worthSending(plans, 1).map((x) => Number(x.valueUsd / 10n ** 12n) / 1e6)).toEqual([1, 25]);
});

test("the minimum is checked on the lot after its shave", () => {
  // $1.01 planned, shaved to 98% of its size = $0.99: not sent
  expect(worthSending([lot(1.01, 980n, 1_000n)], 1)).toEqual([]);
  expect(worthSending([lot(1.03, 980n, 1_000n)], 1).length).toBe(1);
});

test("a zero minimum keeps every lot (the old behavior)", () => {
  expect(worthSending([lot(0.0002)], 0).length).toBe(1);
  expect(E18 > 0n).toBe(true);
});

test("belowNavFloor: under $7 of holdings only cuts go; 0 turns it off", async () => {
  const { belowNavFloor } = await import("./plan");
  const usd = (n: number) => ({ valueUsd: BigInt(Math.round(n * 1e6)) * 10n ** 12n });
  expect(belowNavFloor([usd(2.96), usd(1.2)], 7)).toBe(true); // Global Growth, $4.16
  expect(belowNavFloor([usd(2.96), usd(2.9), usd(3.53)], 7)).toBe(false); // Base Growth, $9.39
  expect(belowNavFloor([usd(7)], 7)).toBe(false);
  expect(belowNavFloor([usd(0.01)], 0)).toBe(false);
});
