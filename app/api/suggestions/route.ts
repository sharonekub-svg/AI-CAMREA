import { NextRequest, NextResponse } from "next/server";
import { getAccount } from "@/lib/broker";
import { generateSuggestions } from "@/lib/suggest";
import { SP500_SAMPLE } from "@/lib/sp500";
import { Permissions } from "@/lib/types";

export const dynamic = "force-dynamic";

// Returns SUGGESTIONS ONLY. This endpoint never places an order.
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const perms: Permissions = {
      allowedUniverse: body.allowedUniverse === "ALL" ? "ALL" : "SP500",
      maxAccountDeployPct: clamp(Number(body.maxAccountDeployPct), 0, 100, 50),
      maxPositionPct: clamp(Number(body.maxPositionPct), 0, 100, 10),
      stopLossPct: body.stopLossPct ? clamp(Number(body.stopLossPct), 0, 90, 8) : undefined,
      requireApproval: true,
    };

    const account = await getAccount();
    const candidates: string[] = Array.isArray(body.candidates) && body.candidates.length
      ? body.candidates
      : SP500_SAMPLE;
    const filters = body.filters && typeof body.filters === "object" ? body.filters : {};

    const suggestions = await generateSuggestions(account, perms, candidates, filters);
    return NextResponse.json({ suggestions, account, perms });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

function clamp(n: number, min: number, max: number, fallback: number): number {
  if (Number.isNaN(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}
