import { Snaptrade } from "snaptrade-typescript-sdk";
import { AccountSnapshot, Position, Suggestion } from "./types";
import { DEMO_USER_ID, getUser, saveUser, setConnectedAccount } from "./snaptrade-store";

const CLIENT_ID = process.env.SNAPTRADE_CLIENT_ID;
const CONSUMER_KEY = process.env.SNAPTRADE_CONSUMER_KEY;

export function hasSnapTrade(): boolean {
  return Boolean(CLIENT_ID && CONSUMER_KEY);
}

function client(): Snaptrade {
  return new Snaptrade({ clientId: CLIENT_ID as string, consumerKey: CONSUMER_KEY as string });
}

// 1) Register the user with SnapTrade (idempotent for our demo user) and return
//    the OAuth connection-portal URL where they link their real brokerage.
export async function getConnectUrl(): Promise<string> {
  if (!hasSnapTrade()) {
    // MOCK: pretend the user opened the portal and linked a brokerage.
    saveUser({ userId: DEMO_USER_ID, userSecret: "mock-secret", connectedAccountId: "mock-acct" });
    return "/?mock_connected=1";
  }

  let user = getUser(DEMO_USER_ID);
  if (!user) {
    const reg = await client().authentication.registerSnapTradeUser({ userId: DEMO_USER_ID });
    user = { userId: DEMO_USER_ID, userSecret: (reg.data as any).userSecret };
    saveUser(user);
  }

  const login = await client().authentication.loginSnapTradeUser({
    userId: user.userId,
    userSecret: user.userSecret,
  });
  const url = (login.data as any)?.redirectURI;
  if (!url) throw new Error("SnapTrade did not return a connection URL.");
  return url;
}

// 2) List the brokerage accounts the user linked through the portal.
export async function listAccounts(): Promise<{ id: string; name: string }[]> {
  if (!hasSnapTrade()) return [{ id: "mock-acct", name: "Mock Brokerage ••1234" }];

  const user = getUser(DEMO_USER_ID);
  if (!user) return [];
  const res = await client().accountInformation.listUserAccounts({
    userId: user.userId,
    userSecret: user.userSecret,
  });
  const accounts = (res.data as any[]) || [];
  if (accounts[0]?.id) setConnectedAccount(DEMO_USER_ID, accounts[0].id);
  return accounts.map((a) => ({ id: a.id, name: a.name || a.number || a.id }));
}

// 3) Read balances + positions and normalise to our AccountSnapshot shape.
export async function getAccountSnapshot(): Promise<AccountSnapshot> {
  if (!hasSnapTrade()) {
    return { equity: 100_000, cash: 100_000, deployed: 0, positions: [], mock: true };
  }

  const user = getUser(DEMO_USER_ID);
  const accountId = user?.connectedAccountId;
  if (!user || !accountId) {
    return { equity: 0, cash: 0, deployed: 0, positions: [], mock: false };
  }

  const [balRes, posRes] = await Promise.all([
    client().accountInformation.getUserAccountBalance({ userId: user.userId, userSecret: user.userSecret, accountId }),
    client().accountInformation.getUserAccountPositions({ userId: user.userId, userSecret: user.userSecret, accountId }),
  ]);

  const balances = (balRes.data as any[]) || [];
  const cash = balances.reduce((sum, b) => sum + (Number(b.cash) || 0), 0);

  const rawPositions = (posRes.data as any[]) || [];
  const positions: Position[] = rawPositions.map((p) => {
    const symbol = p.symbol?.symbol?.symbol || p.symbol?.raw_symbol || p.symbol || "?";
    const qty = Number(p.units) || 0;
    const avgPrice = Number(p.average_purchase_price) || 0;
    const price = Number(p.price) || avgPrice;
    return { symbol: String(symbol), qty, avgPrice, marketValue: qty * price };
  });

  const positionsValue = positions.reduce((sum, p) => sum + p.marketValue, 0);
  const deployed = positions.reduce((sum, p) => sum + p.avgPrice * p.qty, 0);

  return { equity: cash + positionsValue, cash, deployed, positions, mock: false };
}

// 4) Place a market order on the connected account. Called only from
//    /api/execute, after server-side guardrail re-validation.
export async function placeOrder(
  s: Suggestion
): Promise<{ id: string; status: string; mock: boolean }> {
  if (!hasSnapTrade()) {
    return { id: `mock-${Date.now()}`, status: "accepted (mock)", mock: true };
  }

  const user = getUser(DEMO_USER_ID);
  const accountId = user?.connectedAccountId;
  if (!user || !accountId) throw new Error("No connected brokerage account.");

  // placeForceOrder skips the impact preview. The exact field set can vary by
  // SnapTrade SDK version — verify against the current docs when you add keys.
  const res = await client().trading.placeForceOrder({
    userId: user.userId,
    userSecret: user.userSecret,
    account_id: accountId,
    action: s.side === "buy" ? "BUY" : "SELL",
    order_type: "Market",
    time_in_force: "Day",
    units: s.qty,
    symbol: s.symbol,
  } as any);

  const order = res.data as any;
  return { id: order?.brokerage_order_id || order?.id || "unknown", status: order?.status || "submitted", mock: false };
}
