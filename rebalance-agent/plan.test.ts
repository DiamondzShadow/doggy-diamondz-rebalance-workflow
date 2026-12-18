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
