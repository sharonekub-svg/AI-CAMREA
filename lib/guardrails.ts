import { AccountSnapshot, GuardrailResult, Permissions, Suggestion } from "./types";
import { isInUniverse } from "./sp500";

// Server-side enforcement of the user's permissions. This is the single source
// of truth — both the suggestion generator and /api/execute call it. NEVER trust
// the client to have respected the limits; re-validate every order here.
export function validateSuggestion(
  s: Suggestion,
  account: AccountSnapshot,
  perms: Permissions
): GuardrailResult {
  if (s.qty <= 0) {
    return { ok: false, reason: "Quantity must be positive." };
  }

  if (s.side === "buy" && !isInUniverse(s.symbol, perms.allowedUniverse)) {
    return {
      ok: false,
      reason: `${s.symbol} is outside the allowed universe (${perms.allowedUniverse}).`,
    };
  }

  const equity = account.equity;
  if (equity <= 0) {
    return { ok: false, reason: "Account equity is zero or unavailable." };
  }

  const cost = s.estPrice * s.qty;

  // Single-position cap.
  const positionPct = (cost / equity) * 100;
  if (s.side === "buy" && positionPct > perms.maxPositionPct + 1e-6) {
    return {
      ok: false,
      reason: `Position would be ${positionPct.toFixed(1)}% of equity, over the ${perms.maxPositionPct}% per-position limit.`,
    };
  }

  // Total-deployment cap (existing deployed + this new buy).
  if (s.side === "buy") {
    const maxDeploy = (perms.maxAccountDeployPct / 100) * equity;
    const projectedDeployed = account.deployed + cost;
    if (projectedDeployed > maxDeploy + 1e-6) {
      return {
        ok: false,
        reason: `Total deployment would reach ${((projectedDeployed / equity) * 100).toFixed(1)}% of equity, over the ${perms.maxAccountDeployPct}% cap.`,
      };
    }
    if (cost > account.cash + 1e-6) {
      return { ok: false, reason: "Insufficient cash for this order." };
    }
  }

  return { ok: true };
}

// How much new capital the agent is still allowed to deploy right now.
export function remainingDeployBudget(account: AccountSnapshot, perms: Permissions): number {
  const maxDeploy = (perms.maxAccountDeployPct / 100) * account.equity;
  return Math.max(0, Math.min(maxDeploy - account.deployed, account.cash));
}
