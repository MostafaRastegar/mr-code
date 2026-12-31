import { NextResponse } from "next/server";
import { useTemplate } from "@/lib/db";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

// POST /api/templates/[id]/use  { columnId }
export async function POST(request: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const body = await request.json().catch(() => ({}));
    const columnId = typeof body?.columnId === "string" ? body.columnId : "";
    if (!columnId) return NextResponse.json({ error: "columnId is required" }, { status: 400 });

    const card = useTemplate(id, columnId);
    return NextResponse.json(card, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not use template" },
      { status: 400 }
    );
  }
}
