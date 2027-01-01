import { NextResponse } from "next/server";
import { searchBoardCards } from "@/lib/db";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

const DUES = ["all", "overdue", "today", "upcoming", "none"] as const;

export async function GET(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const url = new URL(request.url);
  const query = url.searchParams.get("q") ?? "";
  const labelIds = (url.searchParams.get("labels") ?? "")
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);
  const rawDue = url.searchParams.get("due") ?? "all";
  const due = (DUES as readonly string[]).includes(rawDue)
    ? (rawDue as (typeof DUES)[number])
    : "all";
  const today = url.searchParams.get("today") ?? undefined;
  const rawLimit = url.searchParams.get("limit");
  const limit = rawLimit && /^\d+$/.test(rawLimit) ? Number(rawLimit) : undefined;

  const result = searchBoardCards(id, { query, labelIds, due, today, limit });
  return NextResponse.json(result);
}
