// A representative sample of large-cap S&P 500 symbols.
// In production, fetch the live index constituents from a data provider.
// This sample is enough to demonstrate the "only trade the S&P" guardrail.
export const SP500_SAMPLE: string[] = [
  "AAPL", "MSFT", "NVDA", "AMZN", "GOOGL", "META", "BRK.B", "LLY", "AVGO", "TSLA",
  "JPM", "V", "UNH", "XOM", "MA", "JNJ", "PG", "HD", "COST", "MRK",
  "ABBV", "CVX", "PEP", "ADBE", "KO", "WMT", "CRM", "BAC", "MCD", "NFLX",
  "ACN", "TMO", "CSCO", "ABT", "LIN", "DIS", "INTC", "AMD", "QCOM", "TXN",
];

export function isInUniverse(symbol: string, universe: "SP500" | "ALL"): boolean {
  if (universe === "ALL") return true;
  return SP500_SAMPLE.includes(symbol.toUpperCase());
}
