import { describe, expect, test } from "bun:test";
import { lineupShouldStart, maxDrift, validateProposal } from "./policy";

const USDG_V = "0xbeeff72b77e7584a450e887125f25e8d8819016a";
const USDC_V = "0x5c0c306aaa9f877de636f4d5822ca9f2e81563ba";
const WBTC = "0x2f2a2543b76a4166549f7aab2e75bef0aefc5b0f";
const WETH = "0x82af49447d8a07e3bd95bd0d56f35241523fbab1";

describe("lineup start", () => {
  // G1 on 12-06: on chain 80% bbqUSDG; the config lineup moves that 80% to bbqUSDC; holdings drift only 316 bps
  const onChain = [{ token: USDG_V, weightBps: 8000 }, { token: WETH, weightBps: 1000 }, { token: WBTC, weightBps: 1000 }];
  const lineup = [{ token: USDG_V, weightBps: 0 }, { token: WETH, weightBps: 1000 }, { token: WBTC, weightBps: 1000 }, { token: USDC_V, weightBps: 8000 }];

  test("a changed lineup starts a rebalance even inside the drift band", () => {
    expect(maxDrift(onChain, lineup)).toBe(8000);
    expect(lineupShouldStart(false, 316, maxDrift(onChain, lineup), 500)).toBe(true);
  });
  test("an unchanged lineup inside the band holds", () => {
    expect(lineupShouldStart(false, 316, maxDrift(onChain, onChain), 500)).toBe(false);
  });
  test("drift past the band still starts one", () => {
    expect(lineupShouldStart(false, 600, 0, 500)).toBe(true);
  });
  test("never while a rebalance is open", () => {
    expect(lineupShouldStart(true, 9000, 8000, 500)).toBe(false);
  });
  test("G1's new lineup passes its policy (old vault to 0, new vault 80%)", () => {
    const policy = {
      allowed: [USDC_V, USDG_V, WBTC, WETH], minWeightBps: 0, maxWeightBps: 9000, maxChangeBps: 10000, driftBandBps: 500,
      bounds: { [USDC_V]: { min: 7500, max: 8500 }, [USDG_V]: { min: 0, max: 0 }, [WBTC]: { min: 500, max: 1500 }, [WETH]: { min: 500, max: 1500 } },
    };
    expect(validateProposal(onChain, lineup, policy as never)).toEqual([]);
  });
});
