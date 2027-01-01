import { NextResponse } from "next/server";
import { deleteBoard, getArchivedCards, getBoard, listBoards, updateBoard } from "@/lib/db";
import type { BoardPatch } from "@/lib/db";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const url = new URL(request.url);
  const rawLimit = url.searchParams.get("cardLimit");
  const cardLimit = rawLimit && /^\d+$/.test(rawLimit) ? Number(rawLimit) : null;
  const board = getBoard(id, { cardLimit });
  if (!board) return NextResponse.json({ error: "Board not found" }, { status: 404 });
  return NextResponse.json({ board, boards: listBoards(), archived: getArchivedCards(id) });
}

export async function PATCH(request: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const body = await request.json().catch(() => ({}));
    const patch: BoardPatch = {};

    if (body?.title !== undefined) {
      const title = typeof body.title === "string" ? body.title.trim() : "";
      if (!title) return NextResponse.json({ error: "Title is required" }, { status: 400 });
      patch.title = title;
    }
    if (body?.autoArchiveDays !== undefined) {
      if (body.autoArchiveDays === null) {
        patch.autoArchiveDays = null;
      } else if (typeof body.autoArchiveDays === "number" && Number.isFinite(body.autoArchiveDays) && body.autoArchiveDays >= 0) {
        patch.autoArchiveDays = body.autoArchiveDays;
      } else {
        return NextResponse.json({ error: "autoArchiveDays must be a number or null" }, { status: 400 });
      }
    }
    if (Object.keys(patch).length === 0) {
      return NextResponse.json({ error: "Nothing to update" }, { status: 400 });
    }

    const board = updateBoard(id, patch);
    if (!board) return NextResponse.json({ error: "Board not found" }, { status: 404 });
    return NextResponse.json({ board, boards: listBoards(), archived: getArchivedCards(id) });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not update board" },
      { status: 400 }
    );
  }
}

export async function DELETE(_request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const deleted = deleteBoard(id);
  if (!deleted) return NextResponse.json({ error: "Board not found" }, { status: 404 });
  return NextResponse.json({ ok: true, boards: listBoards() });
}
