import { NextResponse } from "next/server";
import { createLabel } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const boardId = typeof body?.boardId === "string" ? body.boardId : "";
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    const color = typeof body?.color === "string" && body.color ? body.color : "pink";
    if (!boardId) return NextResponse.json({ error: "boardId is required" }, { status: 400 });
    if (!name) return NextResponse.json({ error: "Name is required" }, { status: 400 });

    const label = createLabel(boardId, name, color);
    return NextResponse.json(label, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not create label" },
      { status: 400 }
    );
  }
}
