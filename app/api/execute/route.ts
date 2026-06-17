import { NextRequest, NextResponse } from "next/server";
import { getAccount, placeOrder } from "@/lib/broker";
import { validateSuggestion } from "@/lib/guardrails";
import { Permissions, Suggestion } from "@/lib/types";

export const dynamic = "force-dynamic";

// Places ONE order, and only after:
//   1. The client sends an explicitly user-approved suggestion.
//   2. We RE-VALIDATE it server-side against the user's guardrails.
// This is the human-in-the-loop boundary that keeps the tool non-discretionary.
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();

    if (body.approved !== true) {
      return NextResponse.json(
        { error: "Order rejected: explicit user approval is required." },
        { status: 403 }
      );
    }

    const s: Suggestion = body.suggestion;
    const perms: Permissions = body.perms;
    if (!s || !perms) {
      return NextResponse.json({ error: "Missing suggestion or permissions." }, { status: 400 });
    }

    // Re-fetch live account state and re-check limits — do not trust the client.
    const account = await getAccount();
    const check = validateSuggestion(s, account, { ...perms, requireApproval: true });
    if (!check.ok) {
      return NextResponse.json(
        { error: `Order blocked by guardrails: ${check.reason}` },
        { status: 422 }
      );
    }

    const order = await placeOrder(s);
    return NextResponse.json({ ok: true, order });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
