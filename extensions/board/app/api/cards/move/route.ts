import { NextResponse } from "next/server";
import { moveCard } from "@/lib/db";
import type { MoveAnchor } from "@/lib/db";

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

    const hasAnchor = "aboveCardId" in body || "belowCardId" in body;
    const anchor: MoveAnchor | undefined = hasAnchor
      ? {
          aboveCardId: typeof body?.aboveCardId === "string" ? body.aboveCardId : null,
          belowCardId: typeof body?.belowCardId === "string" ? body.belowCardId : null,
        }
      : undefined;

    moveCard(cardId, toColumnId, orderedCardIds, anchor);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not move card" },
      { status: 400 }
    );
  }
}
