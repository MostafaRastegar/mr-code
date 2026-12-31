import { NextResponse } from "next/server";
import { createCard } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const columnId = typeof body?.columnId === "string" ? body.columnId : "";
    const title = typeof body?.title === "string" ? body.title.trim() : "";
    const description = typeof body?.description === "string" ? body.description : "";
    if (!columnId) return NextResponse.json({ error: "columnId is required" }, { status: 400 });
    if (!title) return NextResponse.json({ error: "Title is required" }, { status: 400 });

    const card = createCard(columnId, title, description);
    return NextResponse.json(card, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not create card" },
      { status: 400 }
    );
  }
}
