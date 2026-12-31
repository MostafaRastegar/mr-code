import { NextResponse } from "next/server";
import { setCardArchived } from "@/lib/db";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

// POST /api/cards/[id]/archive  { archived: true | false }
// Archiving hides a card from the board; un-archiving restores it to its list.
export async function POST(request: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const body = await request.json().catch(() => ({}));
    if (typeof body?.archived !== "boolean") {
      return NextResponse.json({ error: "archived must be true or false" }, { status: 400 });
    }
    const card = setCardArchived(id, body.archived);
    if (!card) return NextResponse.json({ error: "Card not found" }, { status: 404 });
    return NextResponse.json(card);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not update archive" },
      { status: 400 }
    );
  }
}
