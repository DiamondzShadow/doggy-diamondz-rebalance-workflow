// Copied from agent/src/policy.ts (pure TS, QuickJS-safe). Keep the two in sync.
// Off-chain policy layer. The basket contract already enforces the hard limits (weights sum to
// 100%, Chainlink-floored auctions, size caps, redeem always open). This layer adds the
// judgement limits an AI proposal must also pass before anything is sent.

export interface Policy {
  /** Tokens the agent may hold (lower-case addresses). Must already be priced by the oracle. */
  allowed: string[];
  minWeightBps: number; // per-token floor for any token kept (0 allowed = exit)
  maxWeightBps: number; // per-token cap, e.g. 6000 = 60%
  /** Hard floors/caps for specific tokens, e.g. a stable sleeve ≥ 20%. */
  bounds?: Record<string, { min?: number; max?: number }>;
  maxChangeBps: number; // max |new − current target| per token per rebalance
  driftBandBps: number; // do nothing unless some weight is this far off
  maxDiscountBps: number; // auction floor vs Chainlink (contract caps at 1000)
  maxAuctionBps: number; // per-auction size cap as share of NAV
  startPremiumBps: number; // auction start above fair
  auctionSecs: number;
  rebalanceTtlSecs: number;
  humanApprovalUsd: number; // auctions bigger than this need --approve
  /** --vote: Claude and Gemini must agree within this many bps per token. */
  agreeBps?: number;
}

export interface Weight {
  token: string; // lower-case address
  weightBps: number;
}

export function validateProposal(current: Weight[], proposal: Weight[], p: Policy): string[] {
  const v: string[] = [];
  const allowed = new Set(p.allowed.map((a) => a.toLowerCase()));
  const seen = new Set<string>();
  let sum = 0;
  for (const w of proposal) {
    const t = w.token.toLowerCase();
    if (!allowed.has(t)) v.push(`${t} is not on the allowed list`);
    if (seen.has(t)) v.push(`${t} appears twice`);
    seen.add(t);
    if (!Number.isInteger(w.weightBps) || w.weightBps < 0) v.push(`${t} weight must be a non-negative integer`);
    if (w.weightBps > 0 && w.weightBps < p.minWeightBps) v.push(`${t} weight ${w.weightBps} below min ${p.minWeightBps} (use 0 to exit)`);
    if (w.weightBps > p.maxWeightBps) v.push(`${t} weight ${w.weightBps} above max ${p.maxWeightBps}`);
    const b = p.bounds?.[t];
    if (b?.min !== undefined && w.weightBps < b.min) v.push(`${t} weight ${w.weightBps} below its floor ${b.min}`);
    if (b?.max !== undefined && w.weightBps > b.max) v.push(`${t} weight ${w.weightBps} above its cap ${b.max}`);
    sum += w.weightBps;
  }
  if (sum !== 10_000) v.push(`weights sum to ${sum}, must be 10000`);
  for (const [t, b] of Object.entries(p.bounds ?? {})) {
    if (b.min && b.min > 0 && !seen.has(t.toLowerCase())) v.push(`${t} has a floor of ${b.min} but is missing`);
  }
  const cur = new Map(current.map((w) => [w.token.toLowerCase(), w.weightBps]));
  const all = new Set([...cur.keys(), ...seen]);
  const prop = new Map(proposal.map((w) => [w.token.toLowerCase(), w.weightBps]));
  for (const t of all) {
    const d = Math.abs((prop.get(t) ?? 0) - (cur.get(t) ?? 0));
    if (d > p.maxChangeBps) v.push(`${t} changes by ${d} bps, max ${p.maxChangeBps} per rebalance`);
  }
  return v;
}

/** Largest |actual − target| in bps. */
export function maxDrift(actual: Weight[], target: Weight[]): number {
  const a = new Map(actual.map((w) => [w.token.toLowerCase(), w.weightBps]));
  const t = new Map(target.map((w) => [w.token.toLowerCase(), w.weightBps]));
  let m = 0;
  for (const k of new Set([...a.keys(), ...t.keys()])) m = Math.max(m, Math.abs((a.get(k) ?? 0) - (t.get(k) ?? 0)));
  return m;
}

/** Lineup strategy: start a rebalance (only while none is open) when the holdings drifted a band away from the
 *  on-chain targets, or when the approved lineup itself is a band away from them. The second case is how a lineup
 *  changed in the config reaches the basket (G1 bbqUSDG → bbqUSDC, 12-06); without it a new lineup waited for the
 *  holdings to drift on their own. */
export function lineupShouldStart(rebalanceActive: boolean, driftNowBps: number, lineupVsTargetsBps: number, bandBps: number): boolean {
  return !rebalanceActive && (driftNowBps >= bandBps || lineupVsTargetsBps >= bandBps);
}

export function sameWeights(a: Weight[], b: Weight[]): boolean {
  return maxDrift(a, b) === 0;
}
