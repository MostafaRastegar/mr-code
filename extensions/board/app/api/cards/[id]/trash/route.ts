import { NextResponse } from "next/server";
import { setCardTrashed } from "@/lib/db";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

// POST /api/cards/[id]/trash  { trashed: true | false }
// Soft delete: the card is hidden everywhere and can be restored with Undo.
export async function POST(request: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const body = await request.json().catch(() => ({}));
    if (typeof body?.trashed !== "boolean") {
      return NextResponse.json({ error: "trashed must be true or false" }, { status: 400 });
    }
    const card = setCardTrashed(id, body.trashed);
    if (!card) return NextResponse.json({ error: "Card not found" }, { status: 404 });
    return NextResponse.json(card);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not update card" },
      { status: 400 }
    );
  }
}
