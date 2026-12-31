import { NextResponse } from "next/server";
import { deleteBoard, getArchivedCards, getBoard, listBoards, updateBoard } from "@/lib/db";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const board = getBoard(id);
  if (!board) return NextResponse.json({ error: "Board not found" }, { status: 404 });
  return NextResponse.json({ board, boards: listBoards(), archived: getArchivedCards(id) });
}

export async function PATCH(request: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const body = await request.json().catch(() => ({}));
    const title = typeof body?.title === "string" ? body.title.trim() : "";
    if (!title) return NextResponse.json({ error: "Title is required" }, { status: 400 });

    const board = updateBoard(id, title);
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
