import { NextResponse } from "next/server";
import { getBoardMeta } from "@/lib/db";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const meta = getBoardMeta(id);
  if (!meta) return NextResponse.json({ error: "Board not found" }, { status: 404 });
  return NextResponse.json(meta);
}
