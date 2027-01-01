import { NextResponse } from "next/server";
import { getColumnCards } from "@/lib/db";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const url = new URL(request.url);
  const rawOffset = url.searchParams.get("offset");
  const rawLimit = url.searchParams.get("limit");
  const offset = rawOffset && /^\d+$/.test(rawOffset) ? Number(rawOffset) : 0;
  const limit = rawLimit && /^\d+$/.test(rawLimit) ? Number(rawLimit) : 50;

  const result = getColumnCards(id, { offset, limit });
  if (!result) return NextResponse.json({ error: "List not found" }, { status: 404 });
  return NextResponse.json(result);
}
