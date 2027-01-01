"use client";

import type { CSSProperties } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import type { Card, Priority } from "@/lib/types";
import { dueState, formatShortDate } from "@/lib/dates";
import { priorityStyle } from "@/lib/theme";
import { useI18n } from "@/lib/i18n";
import { CardIdBadge } from "./CardIdBadge";
import { LabelChip } from "./LabelChip";

export function PriorityPill({ priority }: { priority: Priority }) {
  const { t } = useI18n();
  const label =
    priority === "high" ? t("prioHigh") : priority === "medium" ? t("prioMedium") : t("prioLow");
  return (
    <span
      style={priorityStyle(priority)}
      className="inline-flex items-center rounded-full px-2 py-[3px] text-[11px] font-extrabold"
    >
      {label}
    </span>
  );
}

export function DuePill({ dueDate }: { dueDate: string }) {
  const { lang, t } = useI18n();
  const kind = dueState(dueDate);
  const text =
    kind === "today"
      ? t("dueToday")
      : kind === "overdue"
        ? t("dueOverdue", { date: formatShortDate(dueDate, lang) })
        : formatShortDate(dueDate, lang);
  const background =
    kind === "overdue"
      ? "var(--due-overdue-bg)"
      : kind === "today"
        ? "var(--due-today-bg)"
        : "var(--due-upcoming-bg)";
  const color =
    kind === "overdue"
      ? "var(--due-overdue-ink)"
      : kind === "today"
        ? "var(--due-today-ink)"
        : "var(--due-upcoming-ink)";
  return (
    <span
      style={{ background, color }}
      className="inline-flex items-center gap-1 rounded-full px-2 py-[3px] text-[11.5px] font-extrabold"
    >
      <span className="text-[10px]">📅</span>
      {text}
    </span>
  );
}

export function ChecklistPill({ done, total }: { done: number; total: number }) {
  const complete = total > 0 && done === total;
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  return (
    <span
      style={{ background: "var(--chip-bg)", color: complete ? "var(--prio-low-ink)" : "var(--chip-ink)" }}
      className="inline-flex items-center gap-1.5 rounded-full px-2 py-[3px] text-[11.5px] font-extrabold"
    >
      ✓ {done}/{total}
      <span className="block h-1.5 w-10 overflow-hidden rounded-full" style={{ background: "var(--track)" }}>
        <span
          className="block h-full rounded-full"
          style={{ width: `${Math.max(10, pct)}%`, background: complete ? "#22C58B" : "var(--pink)" }}
        />
      </span>
    </span>
  );
}

function CommentsPill({ count }: { count: number }) {
  return (
    <span
      style={{ background: "var(--chip-bg)", color: "var(--chip-ink)" }}
      className="inline-flex items-center gap-1 rounded-full px-2 py-[3px] text-[11.5px] font-extrabold"
    >
      <span className="text-[10px]">💬</span>
      {count}
    </span>
  );
}

export function CardContent({ card }: { card: Card }) {
  const doneCount = card.checklist.filter((item) => item.done).length;
  const hasTop = Boolean(card.shortId) || card.labels.length > 0 || card.priority !== null;
  return (
    <>
      {hasTop && (
        <div className="mb-2 flex flex-wrap items-center gap-1.5">
          <CardIdBadge shortId={card.shortId} />
          {card.labels.map((label) => (
            <LabelChip key={label.id} label={label} size="sm" />
          ))}
          {card.priority && (
            <span className="ms-auto">
              <PriorityPill priority={card.priority} />
            </span>
          )}
        </div>
      )}
      <p dir="auto" className="break-words font-sans text-base font-extrabold leading-[1.3] text-plum">
        {card.title}
      </p>
      {card.description && (
        <p dir="auto" className="mt-1.5 break-words text-[13.5px] font-medium leading-[1.4] text-plum-soft">
          {card.description}
        </p>
      )}
      {(card.dueDate || card.checklist.length > 0 || card.comments.length > 0) && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          {card.dueDate && <DuePill dueDate={card.dueDate} />}
          {card.comments.length > 0 && <CommentsPill count={card.comments.length} />}
          {card.checklist.length > 0 && (
            <span className="ms-auto">
              <ChecklistPill done={doneCount} total={card.checklist.length} />
            </span>
          )}
        </div>
      )}
    </>
  );
}

type Props = {
  card: Card;
  onOpen: (card: Card) => void;
  disabled?: boolean;
};

export default function SortableCard({ card, onOpen, disabled = false }: Props) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: card.id,
    data: { type: "card", columnId: card.columnId },
    disabled,
  });
  const overdue = dueState(card.dueDate) === "overdue";

  const style: CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    ...(overdue ? { outline: "1.5px solid var(--overdue-ring)", outlineOffset: "-1.5px" } : {}),
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...(disabled ? {} : listeners)}
      onClick={() => onOpen(card)}
      className={`select-none rounded-[18px] bg-card p-4 shadow-[var(--shadow-card)] transition-shadow hover:shadow-[var(--shadow-card-hover)] ${
        disabled ? "cursor-pointer" : "cursor-grab active:cursor-grabbing"
      } ${isDragging ? "opacity-30" : ""}`}
    >
      <CardContent card={card} />
    </div>
  );
}
