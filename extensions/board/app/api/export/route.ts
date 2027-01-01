import { NextResponse } from "next/server";
import { exportData } from "@/lib/db";

export const dynamic = "force-dynamic";

// GET /api/export — downloads every board as a JSON backup.
export async function GET() {
  const data = exportData();
  const date = new Date().toISOString().slice(0, 10);
  return new NextResponse(JSON.stringify(data, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="mrc-board-backup-${date}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
