import type { Features, Strategy } from "./domain";
export interface SyntheticSignal { key: string; strategy: Strategy; summary: string; value: [number, number]; features: Features }
/** Hand-written illustrative observations. None of this is market data. */
export const SYNTHETIC_SIGNALS: readonly SyntheticSignal[] = [
  { key: "dislocation", strategy: "arbitrage", summary: "Pool price dislocation between two sample pools", value: [200_000, 900_000], features: { liquidity_usd: 2_400_000, price_move_bps: 62, compute_units_estimate: 210_000, program_count: 2, age_seconds: 3 } },
  { key: "fee-spread", strategy: "fee", summary: "Priority fee spread on a sample account", value: [20_000, 110_000], features: { liquidity_usd: 380_000, price_move_bps: 31, compute_units_estimate: 140_000, program_count: 2, age_seconds: 11 } },
  { key: "backrun", strategy: "backrun", summary: "Backrun candidate after a large sample swap", value: [0, 1_500_000], features: { liquidity_usd: 42_000, price_move_bps: 190, compute_units_estimate: 920_000, program_count: 6, age_seconds: 24 } },
  { key: "imbalance", strategy: "liquidity", summary: "Liquidity imbalance in a sample market", value: [50_000, 260_000], features: { liquidity_usd: 910_000, price_move_bps: 44, compute_units_estimate: 180_000, program_count: 3, age_seconds: 7 } },
];
