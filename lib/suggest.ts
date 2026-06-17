import { AccountSnapshot, Permissions, Suggestion } from "./types";
import { remainingDeployBudget, validateSuggestion } from "./guardrails";
import { SP500_SAMPLE } from "./sp500";
import { getPrice } from "./alpaca";
import { getResearch } from "./research";

// Generates BUY suggestions that already respect the user's guardrails, each
// enriched with REAL research (analyst consensus + recent news) gathered by the
// research layer and summarized with citations.
//
// IMPORTANT: This produces suggestions only. It does not place any orders.
// The selection is a simple, transparent equal-weight screen — deliberately NOT
// a price-prediction oracle. The research is information for the human to weigh
// before approving; it is never a forecast.
export async function generateSuggestions(
  account: AccountSnapshot,
  perms: Permissions,
  candidates: string[]
): Promise<Suggestion[]> {
  const universe =
    perms.allowedUniverse === "SP500"
      ? candidates.filter((c) => SP500_SAMPLE.includes(c.toUpperCase()))
      : candidates;

  const budget = remainingDeployBudget(account, perms);
  if (budget <= 0 || universe.length === 0) return [];

  // Spread the budget across up to 3 names, each capped by maxPositionPct.
  const picks = universe.slice(0, 3);
  const perName = budget / picks.length;
  const maxPerPosition = (perms.maxPositionPct / 100) * account.equity;

  const suggestions: Suggestion[] = [];
  for (const symbol of picks) {
    const price = await getPrice(symbol);
    const allocation = Math.min(perName, maxPerPosition);
    const qty = Math.floor(allocation / price);
    if (qty <= 0) continue;

    const s: Suggestion = {
      symbol: symbol.toUpperCase(),
      side: "buy",
      qty,
      estPrice: price,
      estCost: qty * price,
      rationale: ruleRationale(perms, qty, symbol.toUpperCase(), qty * price),
      stopPrice: perms.stopLossPct
        ? Number((price * (1 - perms.stopLossPct / 100)).toFixed(2))
        : undefined,
    };

    // Final guardrail check — never surface a suggestion that violates limits.
    const check = validateSuggestion(s, account, perms);
    if (!check.ok) continue;
    suggestions.push(s);
  }

  // Attach research (the agent's "find the research first" step). Done after the
  // guardrail screen so we only research names we'd actually propose.
  await Promise.all(
    suggestions.map(async (s) => {
      s.research = await getResearch(s.symbol);
    })
  );

  return suggestions;
}

// The guardrail-based explanation. Always deterministic and truthful about WHY
// the size was chosen — distinct from the research summary, which is external.
function ruleRationale(perms: Permissions, qty: number, symbol: string, cost: number): string {
  return (
    `Equal-weight allocation within your ${perms.maxAccountDeployPct}% deploy cap and ` +
    `${perms.maxPositionPct}% per-position limit: ${qty} shares of ${symbol} (~$${cost.toFixed(0)}). ` +
    `Not a forecast — review the research below before approving.`
  );
}
