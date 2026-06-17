// PROTOTYPE-ONLY storage for SnapTrade user secrets and the user's chosen
// connected account. In production this MUST live in a database, encrypted —
// the userSecret is a credential that lets you act on the user's brokerage.
//
// We use a single fixed demo user so the prototype works without auth. A real
// app maps each authenticated user to their own userId + userSecret.

interface SnapUser {
  userId: string;
  userSecret: string;
  connectedAccountId?: string;
}

const store = new Map<string, SnapUser>();

export const DEMO_USER_ID = "demo-user";

export function getUser(userId: string): SnapUser | undefined {
  return store.get(userId);
}

export function saveUser(user: SnapUser): void {
  store.set(user.userId, { ...store.get(user.userId), ...user });
}

export function setConnectedAccount(userId: string, accountId: string): void {
  const u = store.get(userId);
  if (u) u.connectedAccountId = accountId;
}
