import { NextResponse } from "next/server";
import { activeProvider, getAccount } from "@/lib/broker";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const provider = activeProvider();
    const account = await getAccount();
    const connected = provider !== "mock" && account.equity > 0;
    return NextResponse.json({ account, provider, connected });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
