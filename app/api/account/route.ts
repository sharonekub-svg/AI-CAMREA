import { NextResponse } from "next/server";
import { getAccount, hasAlpaca } from "@/lib/alpaca";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const account = await getAccount();
    return NextResponse.json({ account, connected: hasAlpaca() });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
