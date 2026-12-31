import { NextResponse } from "next/server";
import { deleteChecklistItem, updateChecklistItem } from "@/lib/db";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const body = await request.json().catch(() => ({}));
    const patch: { text?: string; done?: boolean } = {};
    if (typeof body?.text === "string" && body.text.trim()) patch.text = body.text.trim();
    if (typeof body?.done === "boolean") patch.done = body.done;
    if (patch.text === undefined && patch.done === undefined) {
      return NextResponse.json({ error: "Nothing to update" }, { status: 400 });
    }

    const updated = updateChecklistItem(id, patch);
    if (!updated) return NextResponse.json({ error: "Item not found" }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not update item" },
      { status: 400 }
    );
  }
}

export async function DELETE(_request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const deleted = deleteChecklistItem(id);
  if (!deleted) return NextResponse.json({ error: "Item not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
