// SAMPLE metadata so natural-language filters (sector / momentum) actually do
// something visible in the prototype. In production this comes from a real
// fundamentals + price-data provider — these momentum scores are illustrative.
export interface SymbolMeta {
  sector: string; // technology | communication | consumer | financials | healthcare | energy | materials
  cap: "large" | "mid" | "small";
  momentum: number; // 0-100, mock proxy for recent price strength
}

export const META: Record<string, SymbolMeta> = {
  AAPL: { sector: "technology", cap: "large", momentum: 72 },
  MSFT: { sector: "technology", cap: "large", momentum: 70 },
  NVDA: { sector: "technology", cap: "large", momentum: 95 },
  AVGO: { sector: "technology", cap: "large", momentum: 88 },
  CRM: { sector: "technology", cap: "large", momentum: 61 },
  ADBE: { sector: "technology", cap: "large", momentum: 48 },
  CSCO: { sector: "technology", cap: "large", momentum: 40 },
  INTC: { sector: "technology", cap: "large", momentum: 22 },
  AMD: { sector: "technology", cap: "large", momentum: 84 },
  QCOM: { sector: "technology", cap: "large", momentum: 55 },
  TXN: { sector: "technology", cap: "large", momentum: 50 },
  ACN: { sector: "technology", cap: "large", momentum: 45 },
  GOOGL: { sector: "communication", cap: "large", momentum: 68 },
  META: { sector: "communication", cap: "large", momentum: 82 },
  NFLX: { sector: "communication", cap: "large", momentum: 78 },
  DIS: { sector: "communication", cap: "large", momentum: 38 },
  AMZN: { sector: "consumer", cap: "large", momentum: 74 },
  TSLA: { sector: "consumer", cap: "large", momentum: 80 },
  HD: { sector: "consumer", cap: "large", momentum: 52 },
  MCD: { sector: "consumer", cap: "large", momentum: 44 },
  COST: { sector: "consumer", cap: "large", momentum: 66 },
  PG: { sector: "consumer", cap: "large", momentum: 41 },
  KO: { sector: "consumer", cap: "large", momentum: 36 },
  PEP: { sector: "consumer", cap: "large", momentum: 33 },
  WMT: { sector: "consumer", cap: "large", momentum: 63 },
  JPM: { sector: "financials", cap: "large", momentum: 69 },
  V: { sector: "financials", cap: "large", momentum: 58 },
  MA: { sector: "financials", cap: "large", momentum: 57 },
  BAC: { sector: "financials", cap: "large", momentum: 60 },
  "BRK.B": { sector: "financials", cap: "large", momentum: 54 },
  UNH: { sector: "healthcare", cap: "large", momentum: 35 },
  LLY: { sector: "healthcare", cap: "large", momentum: 90 },
  JNJ: { sector: "healthcare", cap: "large", momentum: 39 },
  MRK: { sector: "healthcare", cap: "large", momentum: 47 },
  ABBV: { sector: "healthcare", cap: "large", momentum: 56 },
  TMO: { sector: "healthcare", cap: "large", momentum: 43 },
  ABT: { sector: "healthcare", cap: "large", momentum: 46 },
  XOM: { sector: "energy", cap: "large", momentum: 49 },
  CVX: { sector: "energy", cap: "large", momentum: 42 },
  LIN: { sector: "materials", cap: "large", momentum: 51 },
};

export function metaFor(symbol: string): SymbolMeta | undefined {
  return META[symbol.toUpperCase()];
}
