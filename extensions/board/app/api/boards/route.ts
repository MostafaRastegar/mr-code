import { NextResponse } from "next/server";
import { createBoard, listBoards } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(listBoards());
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const title =
      typeof body?.title === "string" && body.title.trim() ? body.title.trim() : "New board";
    const board = createBoard(title);
    return NextResponse.json(board, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not create board" },
      { status: 400 }
    );
  }
}
