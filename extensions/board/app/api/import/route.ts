import { NextResponse } from "next/server";
import { InvalidBackupError, importData, listBoards } from "@/lib/db";

export const dynamic = "force-dynamic";

// POST /api/import — replaces the whole database with a backup from /api/export.
export async function POST(request: Request) {
  try {
    const payload = await request.json().catch(() => null);
    const result = importData(payload);
    return NextResponse.json({ ok: true, ...result, boards: listBoards() });
  } catch (error) {
    if (error instanceof InvalidBackupError) {
      return NextResponse.json({ error: "invalid_backup" }, { status: 400 });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not import backup" },
      { status: 400 }
    );
  }
}
