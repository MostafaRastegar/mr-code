import { NextResponse } from "next/server";
import { moveCard } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const cardId = typeof body?.cardId === "string" ? body.cardId : "";
    const toColumnId = typeof body?.toColumnId === "string" ? body.toColumnId : "";
    const orderedCardIds = Array.isArray(body?.orderedCardIds)
      ? body.orderedCardIds.filter((id: unknown): id is string => typeof id === "string")
      : [];

    if (!cardId || !toColumnId) {
      return NextResponse.json({ error: "cardId and toColumnId are required" }, { status: 400 });
    }

    moveCard(cardId, toColumnId, orderedCardIds);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not move card" },
      { status: 400 }
    );
  }
}
