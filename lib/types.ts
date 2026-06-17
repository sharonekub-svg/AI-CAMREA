// Shared types for the AI trading copilot (Version B).
//
// LEGAL INVARIANT: This is a NON-DISCRETIONARY tool. The AI only produces
// `Suggestion` objects. Orders are placed only via /api/execute, which requires
// an explicit, user-approved suggestion AND re-validates it against the user's
// guardrails server-side. The agent never trades on its own.

export type Universe = "SP500" | "ALL";

export interface Permissions {
  /** Which symbols the agent is allowed to touch. */
  allowedUniverse: Universe;
  /** Max % of total account equity the agent may propose deploying in total. */
  maxAccountDeployPct: number;
  /** Max % of total account equity any single position may represent. */
  maxPositionPct: number;
  /** Optional protective stop-loss percentage applied to suggestions. */
  stopLossPct?: number;
  /**
   * Always true in Version B. Documented here so it cannot be silently flipped:
   * every order requires explicit human approval.
   */
  requireApproval: true;
}

export interface Suggestion {
  symbol: string;
  side: "buy" | "sell";
  qty: number;
  estPrice: number;
  estCost: number;
  rationale: string;
  /** Optional stop-loss price derived from permissions.stopLossPct. */
  stopPrice?: number;
  /**
   * Optional research context attached to the suggestion. The agent gathers
   * REAL analyst data + news from a data provider and summarizes it. It never
   * invents sources; if no provider is configured this is clearly-labeled
   * sample data. The summary is information, NOT a price prediction.
   */
  research?: ResearchReport;
}

/** A single citation backing a research summary. Always a real, clickable URL. */
export interface ResearchSource {
  title: string;
  url: string;
  /** Publisher/source name, e.g. "Reuters". */
  source?: string;
  /** ISO date string when available. */
  publishedAt?: string;
}

/** Aggregated analyst view for a symbol, as reported by the data provider. */
export interface AnalystConsensus {
  strongBuy: number;
  buy: number;
  hold: number;
  sell: number;
  strongSell: number;
  targetMean?: number;
  targetHigh?: number;
  targetLow?: number;
}

export interface ResearchReport {
  symbol: string;
  consensus?: AnalystConsensus;
  /** Real, clickable sources backing everything in the summary. */
  sources: ResearchSource[];
  /** Human-readable summary grounded ONLY in the data above. Never a forecast. */
  summary: string;
  /** True when this is sample data (no research provider configured). */
  mock: boolean;
}

export interface AccountSnapshot {
  equity: number;
  cash: number;
  /** Total cost basis currently deployed in open positions. */
  deployed: number;
  positions: Position[];
  mock: boolean;
}

export interface Position {
  symbol: string;
  qty: number;
  avgPrice: number;
  marketValue: number;
}

export interface GuardrailResult {
  ok: boolean;
  reason?: string;
}
