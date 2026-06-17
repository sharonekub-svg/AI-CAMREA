import { AccountSnapshot, Position, Suggestion } from "./types";

const KEY = process.env.ALPACA_API_KEY_ID;
const SECRET = process.env.ALPACA_API_SECRET_KEY;
const BASE = process.env.ALPACA_BASE_URL || "https://paper-api.alpaca.markets";
const DATA_BASE = "https://data.alpaca.markets";

export function hasAlpaca(): boolean {
  return Boolean(KEY && SECRET);
}

function headers() {
  return {
    "APCA-API-KEY-ID": KEY as string,
    "APCA-API-SECRET-KEY": SECRET as string,
    "Content-Type": "application/json",
  };
}

// ---- MOCK MODE -------------------------------------------------------------
// When no Alpaca keys are present, return a deterministic fake paper account so
// the whole approve-then-execute flow is demoable with no broker connected.
const MOCK_PRICES: Record<string, number> = {
  AAPL: 212, MSFT: 445, NVDA: 126, AMZN: 197, GOOGL: 178, META: 503,
  AMD: 158, NFLX: 685, KO: 62, JPM: 198, V: 275, COST: 845,
};

function mockAccount(): AccountSnapshot {
  return {
    equity: 100_000,
    cash: 100_000,
    deployed: 0,
    positions: [],
    mock: true,
  };
}

export async function getAccount(): Promise<AccountSnapshot> {
  if (!hasAlpaca()) return mockAccount();

  const [acctRes, posRes] = await Promise.all([
    fetch(`${BASE}/v2/account`, { headers: headers(), cache: "no-store" }),
    fetch(`${BASE}/v2/positions`, { headers: headers(), cache: "no-store" }),
  ]);
  if (!acctRes.ok) throw new Error(`Alpaca account error: ${acctRes.status}`);
  const acct = await acctRes.json();
  const rawPositions = posRes.ok ? await posRes.json() : [];

  const positions: Position[] = rawPositions.map((p: any) => ({
    symbol: p.symbol,
    qty: Number(p.qty),
    avgPrice: Number(p.avg_entry_price),
    marketValue: Number(p.market_value),
  }));
  const deployed = positions.reduce((sum, p) => sum + p.avgPrice * p.qty, 0);

  return {
    equity: Number(acct.equity),
    cash: Number(acct.cash),
    deployed,
    positions,
    mock: false,
  };
}

export async function getPrice(symbol: string): Promise<number> {
  if (!hasAlpaca()) return MOCK_PRICES[symbol.toUpperCase()] ?? 100;
  const res = await fetch(
    `${DATA_BASE}/v2/stocks/${encodeURIComponent(symbol)}/trades/latest`,
    { headers: headers(), cache: "no-store" }
  );
  if (!res.ok) return MOCK_PRICES[symbol.toUpperCase()] ?? 100;
  const json = await res.json();
  return Number(json?.trade?.p) || MOCK_PRICES[symbol.toUpperCase()] || 100;
}

// Places a real PAPER order. Only ever called from /api/execute AFTER the
// suggestion has been re-validated against the user's guardrails.
export async function placeOrder(s: Suggestion): Promise<{ id: string; status: string; mock: boolean }> {
  if (!hasAlpaca()) {
    return { id: `mock-${Date.now()}`, status: "accepted (mock)", mock: true };
  }
  const body: any = {
    symbol: s.symbol,
    qty: s.qty,
    side: s.side,
    type: "market",
    time_in_force: "day",
  };
  const res = await fetch(`${BASE}/v2/orders`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Alpaca order error: ${res.status} ${text}`);
  }
  const order = await res.json();
  return { id: order.id, status: order.status, mock: false };
}
