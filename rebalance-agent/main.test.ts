// bun test — pure pieces of the workflow (no CRE runtime needed).
import { describe, expect, test } from "bun:test";
import { existsSync, writeFileSync } from "node:fs";
import { encodeAbiParameters } from "viem";
import { REPORT_ABI, normalise } from "./report";

describe("normalise", () => {
  test("sums to exactly 10000", () => {
    for (const raw of [[5000, 3000, 2000], [3333.5, 3333.5, 3333], [6001, 2000, 1998], [1, 1, 1]]) {
      expect(normalise(raw).reduce((s, x) => s + x, 0)).toBe(10_000);
    }
  });
  test("already-normal weights are unchanged", () => {
    expect(normalise([6000, 2000, 2000])).toEqual([6000, 2000, 2000]);
  });
});

describe("report ABI", () => {
  test("writes a fixture the Solidity receiver test decodes", () => {
    const hex = encodeAbiParameters(REPORT_ABI, [{
      requestedAt: 1_800_000_000n,
      basket: "0x00000000000000000000000000000000000000b1",
      doStart: true,
      tokens: ["0x00000000000000000000000000000000000000a1", "0x00000000000000000000000000000000000000a2"],
      weightsBps: [6000n, 4000n],
      ttl: 259200n,
      maxDiscountBps: 200,
      maxAuctionBps: 2000,
      doOpen: true,
      sell: "0x00000000000000000000000000000000000000a1",
      buy: "0x00000000000000000000000000000000000000a2",
      sellAmount: 123456789n,
      startPrice: 10n ** 27n,
      endPrice: 98n * 10n ** 25n,
      duration: 3600n,
    }]);
    // In the full repository this fixture feeds the Solidity receiver's decode test (evm/test); here it is skipped.
    const fixtures = "../../../evm/test/fixtures";
    if (existsSync(fixtures)) writeFileSync(`${fixtures}/cre_report.hex`, hex);
    expect(hex.startsWith("0x")).toBe(true);
  });
});
