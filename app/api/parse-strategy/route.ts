import { NextRequest, NextResponse } from "next/server";
import { parseStrategy } from "@/lib/strategy";

export const dynamic = "force-dynamic";

// Translates the user's free-text strategy into structured permissions +
// filters. This only INTERPRETS intent — it never selects or places trades.
export async function POST(req: NextRequest) {
  try {
    const { text } = await req.json();
    if (!text || typeof text !== "string") {
      return NextResponse.json({ error: "Provide a strategy description." }, { status: 400 });
    }
    const parsed = await parseStrategy(text);
    return NextResponse.json(parsed);
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
