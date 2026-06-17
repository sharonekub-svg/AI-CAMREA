import { AccountSnapshot, Suggestion } from "./types";
import * as alpaca from "./alpaca";
import * as snaptrade from "./snaptrade";

export type Provider = "snaptrade" | "alpaca" | "mock";

// SnapTrade (connect-your-own-broker) takes priority; then a direct Alpaca
// paper account; otherwise everything runs in mock mode.
export function activeProvider(): Provider {
  if (snaptrade.hasSnapTrade()) return "snaptrade";
  if (alpaca.hasAlpaca()) return "alpaca";
  return "mock";
}

export async function getAccount(): Promise<AccountSnapshot> {
  if (activeProvider() === "snaptrade") return snaptrade.getAccountSnapshot();
  return alpaca.getAccount();
}

export async function placeOrder(s: Suggestion) {
  if (activeProvider() === "snaptrade") return snaptrade.placeOrder(s);
  return alpaca.placeOrder(s);
}
