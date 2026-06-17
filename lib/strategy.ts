import Anthropic from "@anthropic-ai/sdk";
import { Permissions } from "./types";

export interface StrategyFilters {
  sector?: string; // technology | communication | consumer | financials | healthcare | energy | materials
  cap?: "large" | "mid" | "small";
  minMomentum?: number; // 0-100
}

export interface ParsedStrategy {
  permissions: Omit<Permissions, "requireApproval">;
  filters: StrategyFilters;
  interpretation: string;
}

const DEFAULTS: Omit<Permissions, "requireApproval"> = {
  allowedUniverse: "SP500",
  maxAccountDeployPct: 50,
  maxPositionPct: 10,
  stopLossPct: undefined,
};

// Translate a free-text strategy into structured permissions + filters.
// Tries Claude first; falls back to a deterministic keyword parser (EN + HE) so
// it works with zero API keys.
export async function parseStrategy(text: string): Promise<ParsedStrategy> {
  if (process.env.ANTHROPIC_API_KEY) {
    try {
      return await parseWithClaude(text);
    } catch {
      // fall through to keyword parser
    }
  }
  return keywordParse(text);
}

async function parseWithClaude(text: string): Promise<ParsedStrategy> {
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  const msg = await client.messages.create({
    model: "claude-sonnet-4-6",
    max_tokens: 700,
    system:
      "You convert a user's free-text trading strategy into STRUCTURED PERMISSIONS for a " +
      "non-discretionary tool. You never predict prices. If the user asks for things like " +
      '"stocks that will explode", translate that into a measurable proxy (high momentum / ' +
      "high volatility) and say so plainly in the interpretation, warning it is not a forecast. " +
      "Respond ONLY with JSON of shape: " +
      '{"permissions":{"allowedUniverse":"SP500"|"ALL","maxAccountDeployPct":number,' +
      '"maxPositionPct":number,"stopLossPct":number|null},' +
      '"filters":{"sector":string|null,"cap":"large"|"mid"|"small"|null,"minMomentum":number|null},' +
      '"interpretation":string}',
    messages: [{ role: "user", content: text }],
  });
  const block = msg.content.find((c) => c.type === "text");
  const raw = block && block.type === "text" ? block.text : "{}";
  const json = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1));
  return normalise(json, text);
}

function normalise(json: any, text: string): ParsedStrategy {
  const p = json.permissions || {};
  const f = json.filters || {};
  return {
    permissions: {
      allowedUniverse: p.allowedUniverse === "ALL" ? "ALL" : "SP500",
      maxAccountDeployPct: clamp(p.maxAccountDeployPct, 0, 100, DEFAULTS.maxAccountDeployPct),
      maxPositionPct: clamp(p.maxPositionPct, 0, 100, DEFAULTS.maxPositionPct),
      stopLossPct: p.stopLossPct == null ? undefined : clamp(p.stopLossPct, 0, 90, 8),
    },
    filters: {
      sector: f.sector || undefined,
      cap: ["large", "mid", "small"].includes(f.cap) ? f.cap : undefined,
      minMomentum: f.minMomentum == null ? undefined : clamp(f.minMomentum, 0, 100, 0),
    },
    interpretation: json.interpretation || `Interpreted: ${text}`,
  };
}

// ---- deterministic fallback (no API key needed) ----------------------------
function keywordParse(text: string): ParsedStrategy {
  const t = text.toLowerCase();
  const filters: StrategyFilters = {};
  const notes: string[] = [];

  // sector (English + Hebrew)
  const sectorMap: [RegExp, string][] = [
    [/tech|technology|טכנולוג|צ'יפ|שבב|semiconductor/, "technology"],
    [/health|biotech|pharma|בריאות|ביוטק|תרופ/, "healthcare"],
    [/energy|oil|gas|אנרגיה|נפט/, "energy"],
    [/bank|financ|פיננס|בנק/, "financials"],
    [/consumer|retail|צריכה|קמעונ/, "consumer"],
    [/media|communicat|תקשורת|מדיה/, "communication"],
  ];
  for (const [re, sector] of sectorMap) {
    if (re.test(t)) { filters.sector = sector; break; }
  }

  // cap
  if (/small[- ]?cap|קטנ/.test(t)) filters.cap = "small";
  else if (/mid[- ]?cap|בינוני/.test(t)) filters.cap = "mid";
  else if (/large[- ]?cap|גדול/.test(t)) filters.cap = "large";

  // "explode" / momentum / growth -> high-momentum proxy
  if (/explod|explos|moon|rocket|huge potential|momentum|growth|התפוצ|יתפוצ|זינוק|מומנט|צמיח/.test(t)) {
    filters.minMomentum = 75;
    notes.push(
      'Interpreted high-upside/"explode" language as a HIGH-MOMENTUM / HIGH-VOLATILITY proxy (momentum ≥ 75). ' +
        "This is NOT a forecast — these names can also fall hard."
    );
  }

  // universe
  const allowedUniverse: "SP500" | "ALL" = /all stock|any stock|כל המניות|הכל/.test(t) ? "ALL" : "SP500";

  // numeric limits
  const maxPositionPct = pickPctNear(t, /(per position|each|position|מניה|פוזיציה)/) ?? DEFAULTS.maxPositionPct;
  const maxAccountDeployPct = pickPctNear(t, /(account|portfolio|total|חשבון|תיק)/) ?? DEFAULTS.maxAccountDeployPct;
  const stopLossPct = pickPctNear(t, /(stop|loss|stop[- ]?loss|סטופ|הפסד)/);

  const summaryBits = [
    filters.sector ? `sector=${filters.sector}` : null,
    filters.cap ? `cap=${filters.cap}` : null,
    filters.minMomentum ? `momentum≥${filters.minMomentum}` : null,
    `deploy≤${maxAccountDeployPct}%`,
    `≤${maxPositionPct}%/position`,
    stopLossPct ? `stop ${stopLossPct}%` : null,
  ].filter(Boolean);

  const interpretation =
    `I read your strategy as: ${summaryBits.join(", ")}.` + (notes.length ? " " + notes.join(" ") : "");

  return {
    permissions: { allowedUniverse, maxAccountDeployPct, maxPositionPct, stopLossPct },
    filters,
    interpretation,
  };
}

// Find a "NN%" near a keyword; else any standalone "NN%".
function pickPctNear(text: string, near: RegExp): number | undefined {
  const all = [...text.matchAll(/(\d{1,3})\s*%/g)];
  if (all.length === 0) return undefined;
  for (const m of all) {
    const idx = m.index ?? 0;
    const window = text.slice(Math.max(0, idx - 25), idx + 5);
    if (near.test(window)) return clamp(Number(m[1]), 0, 100, 0);
  }
  return undefined;
}

function clamp(n: any, min: number, max: number, fallback: number): number {
  const v = Number(n);
  if (Number.isNaN(v)) return fallback;
  return Math.min(max, Math.max(min, v));
}
