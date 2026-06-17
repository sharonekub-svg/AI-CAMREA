import { AnalystConsensus, ResearchReport, ResearchSource } from "./types";
import { summarize } from "./llm";

// Gathers REAL research for a symbol — analyst recommendation trends, price
// targets, and recent company news — then asks the LLM to summarize ONLY that
// data. Every claim is backed by a clickable source. Nothing is predicted.
//
// Data provider: Finnhub (free tier). Set FINNHUB_API_KEY in .env. With no key
// the module returns clearly-labeled SAMPLE data so the flow is demoable.

const FINNHUB_KEY = process.env.FINNHUB_API_KEY;
const BASE = "https://finnhub.io/api/v1";

export function hasResearchProvider(): boolean {
  return Boolean(FINNHUB_KEY);
}

export async function getResearch(symbol: string): Promise<ResearchReport> {
  const sym = symbol.toUpperCase();
  if (!hasResearchProvider()) return mockResearch(sym);

  try {
    const [consensus, sources] = await Promise.all([
      fetchConsensus(sym),
      fetchNews(sym),
    ]);
    const summary = await writeSummary(sym, consensus, sources, false);
    return { symbol: sym, consensus, sources, summary, mock: false };
  } catch {
    // Never let a research failure break the suggestion flow.
    return mockResearch(sym);
  }
}

async function fetchConsensus(sym: string): Promise<AnalystConsensus | undefined> {
  const recRes = await fetch(
    `${BASE}/stock/recommendation?symbol=${encodeURIComponent(sym)}&token=${FINNHUB_KEY}`,
    { cache: "no-store" }
  );
  let base: AnalystConsensus | undefined;
  if (recRes.ok) {
    const rows = await recRes.json();
    const latest = Array.isArray(rows) && rows.length ? rows[0] : null;
    if (latest) {
      base = {
        strongBuy: Number(latest.strongBuy) || 0,
        buy: Number(latest.buy) || 0,
        hold: Number(latest.hold) || 0,
        sell: Number(latest.sell) || 0,
        strongSell: Number(latest.strongSell) || 0,
      };
    }
  }

  // Price target is a separate endpoint (may be unavailable on free tier).
  try {
    const tgtRes = await fetch(
      `${BASE}/stock/price-target?symbol=${encodeURIComponent(sym)}&token=${FINNHUB_KEY}`,
      { cache: "no-store" }
    );
    if (tgtRes.ok) {
      const t = await tgtRes.json();
      if (t && (t.targetMean || t.targetHigh || t.targetLow)) {
        base = {
          ...(base ?? { strongBuy: 0, buy: 0, hold: 0, sell: 0, strongSell: 0 }),
          targetMean: Number(t.targetMean) || undefined,
          targetHigh: Number(t.targetHigh) || undefined,
          targetLow: Number(t.targetLow) || undefined,
        };
      }
    }
  } catch {
    /* price target is optional */
  }

  return base;
}

async function fetchNews(sym: string): Promise<ResearchSource[]> {
  const to = new Date();
  const from = new Date(to.getTime() - 14 * 24 * 60 * 60 * 1000);
  const fmt = (d: Date) => d.toISOString().slice(0, 10);
  const res = await fetch(
    `${BASE}/company-news?symbol=${encodeURIComponent(sym)}&from=${fmt(from)}&to=${fmt(to)}&token=${FINNHUB_KEY}`,
    { cache: "no-store" }
  );
  if (!res.ok) return [];
  const rows = await res.json();
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((r) => r.headline && r.url)
    .slice(0, 4)
    .map((r) => ({
      title: String(r.headline),
      url: String(r.url),
      source: r.source ? String(r.source) : undefined,
      publishedAt: r.datetime ? new Date(r.datetime * 1000).toISOString() : undefined,
    }));
}

// Summarize ONLY the supplied data. The system prompt forbids invention and
// forecasting; the LLM may not add facts that are not present in the input.
async function writeSummary(
  sym: string,
  consensus: AnalystConsensus | undefined,
  sources: ResearchSource[],
  mock: boolean
): Promise<string> {
  const system =
    "You summarize stock research for a non-discretionary tool. STRICT RULES: " +
    "Use ONLY the data provided in the user message. Never invent analysts, numbers, " +
    "or sources. Never predict prices or promise returns. Write 1-2 neutral sentences " +
    "reporting what the data shows (e.g. analyst mix and recent headlines). End by " +
    "reminding the user this is information requiring their own judgment, not advice.";

  const payload = {
    symbol: sym,
    analystConsensus: consensus ?? "not available",
    recentHeadlines: sources.map((s) => s.title),
    isSampleData: mock,
  };

  const out = await summarize(system, JSON.stringify(payload));
  return out ?? deterministicSummary(sym, consensus, sources, mock);
}

// Used when no LLM is configured, or as a guaranteed fallback. Pure string
// assembly from the real numbers — no model, no risk of hallucination.
function deterministicSummary(
  sym: string,
  consensus: AnalystConsensus | undefined,
  sources: ResearchSource[],
  mock: boolean
): string {
  const parts: string[] = [];
  if (consensus) {
    const bull = consensus.strongBuy + consensus.buy;
    const bear = consensus.sell + consensus.strongSell;
    parts.push(
      `Analyst mix for ${sym}: ${bull} buy / ${consensus.hold} hold / ${bear} sell.`
    );
    if (consensus.targetMean) {
      parts.push(`Mean price target ~$${consensus.targetMean}.`);
    }
  } else {
    parts.push(`No analyst consensus available for ${sym}.`);
  }
  if (sources.length) parts.push(`${sources.length} recent headline(s) attached.`);
  parts.push(
    mock
      ? "Sample data — connect a research provider for live coverage. Information only, not advice."
      : "Information only, not a forecast — review the sources before approving."
  );
  return parts.join(" ");
}

// Deterministic, clearly-labeled SAMPLE data. Sources point to a real search so
// nothing fabricated is ever presented as a genuine article.
function mockResearch(sym: string): ResearchReport {
  const consensus: AnalystConsensus = {
    strongBuy: 8,
    buy: 12,
    hold: 6,
    sell: 1,
    strongSell: 0,
    targetMean: undefined,
  };
  const sources: ResearchSource[] = [
    {
      title: `Search analyst coverage and news for ${sym}`,
      url: `https://www.google.com/search?q=${encodeURIComponent(sym + " stock analyst rating news")}`,
      source: "sample",
    },
  ];
  const summary = deterministicSummary(sym, consensus, sources, true);
  return { symbol: sym, consensus, sources, summary, mock: true };
}
