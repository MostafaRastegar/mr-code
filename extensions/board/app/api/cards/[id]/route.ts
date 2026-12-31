import { NextResponse } from "next/server";
import { deleteCard, getCard, updateCard } from "@/lib/db";
import type { CardPatch } from "@/lib/db";
import type { Priority } from "@/lib/types";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

const PRIORITIES: Priority[] = ["low", "medium", "high"];

export async function GET(_request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const card = getCard(id);
  if (!card) return NextResponse.json({ error: "Card not found" }, { status: 404 });
  return NextResponse.json(card);
}

export async function PATCH(request: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const existing = getCard(id);
    if (!existing) return NextResponse.json({ error: "Card not found" }, { status: 404 });

    const body = await request.json().catch(() => ({}));
    const patch: CardPatch = {};

    if (body?.title !== undefined) {
      if (typeof body.title !== "string" || !body.title.trim()) {
        return NextResponse.json({ error: "Title is required" }, { status: 400 });
      }
      patch.title = body.title.trim();
    }
    if (typeof body?.description === "string") patch.description = body.description;
    if (body?.dueDate === null) {
      patch.dueDate = null;
    } else if (body?.dueDate !== undefined) {
      if (typeof body.dueDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(body.dueDate)) {
        return NextResponse.json({ error: "dueDate must be YYYY-MM-DD" }, { status: 400 });
      }
      patch.dueDate = body.dueDate;
    }
    if (body?.priority === null) {
      patch.priority = null;
    } else if (body?.priority !== undefined) {
      if (typeof body.priority !== "string" || !(PRIORITIES as string[]).includes(body.priority)) {
        return NextResponse.json({ error: "priority must be low, medium or high" }, { status: 400 });
      }
      patch.priority = body.priority as Priority;
    }
    if (Array.isArray(body?.labelIds)) {
      patch.labelIds = body.labelIds.filter((x: unknown): x is string => typeof x === "string");
    }

    const card = updateCard(id, patch);
    return NextResponse.json(card);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not update card" },
      { status: 400 }
    );
  }
}

export async function DELETE(_request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const deleted = deleteCard(id);
  if (!deleted) return NextResponse.json({ error: "Card not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
