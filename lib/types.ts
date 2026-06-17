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
