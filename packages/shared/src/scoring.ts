import type { Features, Risk } from "./domain";

export const SCORING_VERSION = "rules-1";
export const WEIGHTS = { liquidity: 0.3, price_move: 0.25, compute: 0.15, constraints: 0.1, freshness: 0.2 } as const;
export interface Contribution { key: keyof typeof WEIGHTS; label: string; observed: string; normalised: number; weight: number; points: number }
export interface Score { score: number; risk: Risk; confidence: number; breakdown: Contribution[] }

const clamp = (n: number) => Math.min(1, Math.max(0, n));

/** Deterministic, explainable ranking. It is NOT a probability of profit or of landing. */
export function scoreOpportunity(f: Features): Score {
  const parts: Array<[keyof typeof WEIGHTS, string, string, number]> = [
    ["liquidity", "Liquidity depth", `$${Math.round(f.liquidity_usd).toLocaleString("en-GB")}`, clamp(Math.log10(1 + f.liquidity_usd) / 7)],
    ["price_move", "Price movement", `${f.price_move_bps} bps`, clamp(f.price_move_bps / 100)],
    ["compute", "Compute headroom", `${f.compute_units_estimate.toLocaleString("en-GB")} CU`, clamp(1 - f.compute_units_estimate / 1_400_000)],
    ["constraints", "Account/program simplicity", `${f.program_count} programs`, clamp(1 - (f.program_count - 1) / 8)],
    ["freshness", "Freshness", `${f.age_seconds}s old`, clamp(1 - f.age_seconds / 60)],
  ];
  const breakdown = parts.map(([key, label, observed, normalised]) => ({ key, label, observed, normalised, weight: WEIGHTS[key], points: Math.round(normalised * WEIGHTS[key] * 1000) / 10 }));
  const score = Math.round(breakdown.reduce((s, b) => s + b.points, 0));
  const riskPoints = (f.liquidity_usd < 50_000 ? 2 : f.liquidity_usd < 500_000 ? 1 : 0) + (f.price_move_bps > 150 ? 1 : 0) +
    (f.compute_units_estimate > 800_000 ? 1 : 0) + (f.program_count > 4 ? 1 : 0) + (f.age_seconds > 20 ? 1 : 0);
  const risk: Risk = riskPoints >= 3 ? "high" : riskPoints >= 1 ? "medium" : "low";
  // data-quality heuristic: stale and thin observations are less trustworthy
  const confidence = Math.round(clamp(0.95 - f.age_seconds / 120 - (f.liquidity_usd < 50_000 ? 0.2 : 0)) * 100) / 100;
  return { score, risk, confidence, breakdown };
}
