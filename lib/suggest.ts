import Anthropic from "@anthropic-ai/sdk";
import { AccountSnapshot, Permissions, Suggestion } from "./types";
import { remainingDeployBudget, validateSuggestion } from "./guardrails";
import { SP500_SAMPLE } from "./sp500";
import { getPrice } from "./alpaca";
import { StrategyFilters } from "./strategy";
import { metaFor } from "./universe-meta";

// Generates BUY suggestions that already respect the user's guardrails.
// IMPORTANT: This produces suggestions only. It does not place any orders.
//
// The selection here is a simple, transparent screen across candidate symbols —
// deliberately NOT a price-prediction oracle. An LLM cannot forecast prices; we
// use it only (optionally) to write a readable rationale and to translate the
// user's free-text strategy into the measurable `filters` applied here.
export async function generateSuggestions(
  account: AccountSnapshot,
  perms: Permissions,
  candidates: string[],
  filters: StrategyFilters = {}
): Promise<Suggestion[]> {
  let universe =
    perms.allowedUniverse === "SP500"
      ? candidates.filter((c) => SP500_SAMPLE.includes(c.toUpperCase()))
      : candidates;

  // Apply the measurable filters derived from the user's strategy.
  universe = universe.filter((sym) => {
    const m = metaFor(sym);
    if (!m) return !filters.sector && !filters.cap && filters.minMomentum == null;
    if (filters.sector && m.sector !== filters.sector) return false;
    if (filters.cap && m.cap !== filters.cap) return false;
    if (filters.minMomentum != null && m.momentum < filters.minMomentum) return false;
    return true;
  });

  // Strongest momentum first, so "high momentum" strategies pick the leaders.
  universe.sort((a, b) => (metaFor(b)?.momentum ?? 0) - (metaFor(a)?.momentum ?? 0));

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
      rationale: "",
      stopPrice: perms.stopLossPct
        ? Number((price * (1 - perms.stopLossPct / 100)).toFixed(2))
        : undefined,
    };

    // Final guardrail check — never surface a suggestion that violates limits.
    const check = validateSuggestion(s, account, perms);
    if (!check.ok) continue;
    suggestions.push(s);
  }

  await attachRationales(suggestions, perms);
  return suggestions;
}

async function attachRationales(suggestions: Suggestion[], perms: Permissions) {
  const fallback = (s: Suggestion) =>
    `Equal-weight allocation within your ${perms.maxAccountDeployPct}% deploy cap and ` +
    `${perms.maxPositionPct}% per-position limit. ${s.qty} shares of ${s.symbol} ` +
    `(~$${s.estCost.toFixed(0)}).${s.stopPrice ? ` Suggested stop near $${s.stopPrice}.` : ""} ` +
    `Not a forecast — review before approving.`;

  if (!process.env.ANTHROPIC_API_KEY) {
    suggestions.forEach((s) => (s.rationale = fallback(s)));
    return;
  }

  try {
    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const msg = await client.messages.create({
      model: "claude-sonnet-4-6",
      max_tokens: 600,
      system:
        "You explain proposed stock BUY suggestions for a non-discretionary tool. " +
        "Be concise and neutral. NEVER promise returns or predict prices. Always remind " +
        "the user this is a suggestion requiring their approval, not advice.",
      messages: [
        {
          role: "user",
          content:
            "Write a one-sentence neutral rationale for each suggestion. " +
            "Respond as a JSON array of strings in the same order.\n" +
            JSON.stringify(suggestions.map((s) => ({ symbol: s.symbol, qty: s.qty, estCost: s.estCost }))),
        },
      ],
    });
    const text = msg.content.find((c) => c.type === "text");
    const parsed = text && text.type === "text" ? JSON.parse(text.text) : null;
    suggestions.forEach((s, i) => {
      s.rationale = Array.isArray(parsed) && parsed[i] ? String(parsed[i]) : fallback(s);
    });
  } catch {
    suggestions.forEach((s) => (s.rationale = fallback(s)));
  }
}
