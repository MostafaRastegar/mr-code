import { NextResponse } from "next/server";
import { createColumn } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const boardId = typeof body?.boardId === "string" ? body.boardId : "";
    const title = typeof body?.title === "string" ? body.title.trim() : "";
    if (!boardId) return NextResponse.json({ error: "boardId is required" }, { status: 400 });
    if (!title) return NextResponse.json({ error: "Title is required" }, { status: 400 });

    const column = createColumn(boardId, title);
    return NextResponse.json(column, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not create list" },
      { status: 400 }
    );
  }
}
