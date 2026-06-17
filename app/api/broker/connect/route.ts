import { NextResponse } from "next/server";
import { getConnectUrl } from "@/lib/snaptrade";

export const dynamic = "force-dynamic";

// Returns the SnapTrade connection-portal URL. The user opens it, logs into
// their real brokerage, and grants access. In mock mode it returns a local URL
// and marks a fake account as linked.
export async function POST() {
  try {
    const url = await getConnectUrl();
    return NextResponse.json({ url });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
