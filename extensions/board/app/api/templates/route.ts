import { NextResponse } from "next/server";
import { createTemplateFromCard } from "@/lib/db";

export const dynamic = "force-dynamic";

// POST /api/templates  { boardId, cardId } — snapshot a card into a template.
export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const boardId = typeof body?.boardId === "string" ? body.boardId : "";
    const cardId = typeof body?.cardId === "string" ? body.cardId : "";
    if (!boardId || !cardId) {
      return NextResponse.json({ error: "boardId and cardId are required" }, { status: 400 });
    }

    const template = createTemplateFromCard(boardId, cardId);
    return NextResponse.json(template, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not save template" },
      { status: 400 }
    );
  }
}
