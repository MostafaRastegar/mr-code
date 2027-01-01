"use client";

import { useEffect, useState } from "react";
import type { CSSProperties } from "react";
import type { FormEvent, KeyboardEvent as ReactKeyboardEvent } from "react";
import type { Card, ChecklistItem, Label, Priority } from "@/lib/types";
import { LABEL_COLORS, PRIORITIES, labelColor, priorityStyle } from "@/lib/theme";
import { addDaysISO, timeAgo } from "@/lib/dates";
import { COLOR_NAMES, useI18n } from "@/lib/i18n";
import { CardIdBadge } from "./CardIdBadge";
import { LabelChip } from "./LabelChip";

type Props = {
  card: Card;
  columnTitle: string;
  boardLabels: Label[];
  onClose: () => void;
  onSave: (data: {
    title: string;
    description: string;
    dueDate: string | null;
    priority: Priority | null;
    labelIds: string[];
  }) => Promise<void> | void;
  onDelete: () => Promise<void> | void;
  onArchive: () => Promise<void> | void;
  onCreateTemplate: () => Promise<void> | void;
  onCreateLabel: (name: string, color: string) => Promise<Label | null>;
  onAddChecklistItem: (text: string) => Promise<void> | void;
  onToggleChecklistItem: (item: ChecklistItem) => Promise<void> | void;
  onDeleteChecklistItem: (itemId: string) => Promise<void> | void;
  onAddComment: (text: string) => Promise<void> | void;
  onDeleteComment: (id: string) => Promise<void> | void;
};

const SECTION_LABEL = "text-[11px] font-extrabold tracking-[0.12em] text-plum-mute";

export default function CardModal({
  card,
  columnTitle,
  boardLabels,
  onClose,
  onSave,
  onDelete,
  onArchive,
  onCreateTemplate,
  onCreateLabel,
  onAddChecklistItem,
  onToggleChecklistItem,
  onDeleteChecklistItem,
  onAddComment,
  onDeleteComment,
}: Props) {
  const { lang, t } = useI18n();

  const [title, setTitle] = useState(card.title);
  const [description, setDescription] = useState(card.description);
  const [dueDate, setDueDate] = useState<string | null>(card.dueDate);
  const [priority, setPriority] = useState<Priority | null>(card.priority);
  const [selectedLabelIds, setSelectedLabelIds] = useState<string[]>(
    card.labels.map((label) => label.id)
  );
  const [saving, setSaving] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const [newItem, setNewItem] = useState("");
  const [itemBusy, setItemBusy] = useState(false);

  const [addingLabel, setAddingLabel] = useState(false);
  const [newLabelName, setNewLabelName] = useState("");
  const [newLabelColor, setNewLabelColor] = useState("pink");
  const [labelBusy, setLabelBusy] = useState(false);

  const [commentText, setCommentText] = useState("");
  const [commentBusy, setCommentBusy] = useState(false);
  const [templateBusy, setTemplateBusy] = useState(false);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const selectedLabels = boardLabels.filter((label) => selectedLabelIds.includes(label.id));

  const total = card.checklist.length;
  const doneCount = card.checklist.filter((item) => item.done).length;
  const pct = total > 0 ? Math.round((doneCount / total) * 100) : 0;

  const quickDues: { label: string; days: number }[] = [
    { label: t("today"), days: 0 },
    { label: t("tomorrow"), days: 1 },
    { label: t("nextWeek"), days: 7 },
  ];

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const nextTitle = title.trim();
    if (!nextTitle || saving) return;
    setSaving(true);
    try {
      await onSave({
        title: nextTitle,
        description: description.trim(),
        dueDate,
        priority,
        labelIds: selectedLabelIds,
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!confirmingDelete) {
      setConfirmingDelete(true);
      return;
    }
    await onDelete();
  }

  function toggleLabel(labelId: string) {
    setSelectedLabelIds((prev) =>
      prev.includes(labelId) ? prev.filter((id) => id !== labelId) : [...prev, labelId]
    );
  }

  async function addItem() {
    const text = newItem.trim();
    if (!text || itemBusy) return;
    setItemBusy(true);
    try {
      await onAddChecklistItem(text);
      setNewItem("");
    } finally {
      setItemBusy(false);
    }
  }

  async function createLabelInline() {
    const name = newLabelName.trim();
    if (!name || labelBusy) return;
    setLabelBusy(true);
    try {
      const label = await onCreateLabel(name, newLabelColor);
      if (label) {
        setSelectedLabelIds((prev) => (prev.includes(label.id) ? prev : [...prev, label.id]));
        setNewLabelName("");
        setNewLabelColor("pink");
        setAddingLabel(false);
      }
    } finally {
      setLabelBusy(false);
    }
  }

  async function postComment() {
    const text = commentText.trim();
    if (!text || commentBusy) return;
    setCommentBusy(true);
    try {
      await onAddComment(text);
      setCommentText("");
    } finally {
      setCommentBusy(false);
    }
  }

  async function saveAsTemplate() {
    if (templateBusy) return;
    setTemplateBusy(true);
    try {
      await onCreateTemplate();
    } finally {
      setTemplateBusy(false);
    }
  }

  function onItemKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      void addItem();
    }
  }

  function onLabelKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      void createLabelInline();
    }
  }

  function onCommentKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      void postComment();
    }
  }

  const dateInputStyle: CSSProperties = { colorScheme: "inherit" };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-[#3D1B2E]/55 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        role="dialog"
        aria-modal="true"
        aria-label={t("cardTitleAria")}
        className="max-h-[92dvh] w-full max-w-[880px] overflow-y-auto rounded-[24px] bg-surface p-4 shadow-[var(--shadow-modal)] sm:rounded-[30px] sm:p-6 md:p-8"
      >
        {/* Top row */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-[13px] font-extrabold"
              style={{ background: "var(--due-today-bg)", color: "var(--due-today-ink)" }}
            >
              <span className="h-2 w-2 rounded-full bg-[#F59E0B]" />
              <bdi>{columnTitle}</bdi>
            </span>
            <CardIdBadge shortId={card.shortId} size="md" />
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("closeCard")}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-tint text-[15px] font-extrabold text-plum transition hover:brightness-95"
          >
            ✕
          </button>
        </div>

        <input
          dir="auto"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder={t("cardTitleAria")}
          aria-label={t("cardTitleAria")}
          className="mt-3 w-full bg-transparent font-display text-[24px] font-semibold leading-tight text-plum outline-none placeholder:text-placeholder sm:mt-4 sm:text-[32px]"
        />
        <p className="mt-1 text-[13px] font-semibold text-ink-subtitle">
          {t("inListEdited", { list: columnTitle, time: timeAgo(card.updatedAt, lang) })}
        </p>

        <div className="my-5 h-px bg-line" />

        <div className="flex flex-col gap-6 md:flex-row">
          {/* Main column */}
          <div className="flex min-w-0 flex-1 flex-col gap-5">
            <div>
              <p className={SECTION_LABEL}>{t("description")}</p>
              <textarea
                dir="auto"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder={t("descriptionPlaceholder")}
                aria-label={t("descriptionAria")}
                className="mt-2 min-h-[100px] w-full resize-y rounded-2xl border border-line-input bg-soft p-4 text-[15px] font-semibold leading-[1.55] text-plum outline-none placeholder:font-medium placeholder:text-placeholder focus:border-bubble focus:ring-2 focus:ring-bubble/20"
              />
            </div>

            {/* Checklist */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-3">
                <p className={SECTION_LABEL}>{t("checklist")}</p>
                {total > 0 && (
                  <span className="text-xs font-extrabold text-bubble-deep">
                    {t("doneOf", { done: doneCount, total })}
                  </span>
                )}
              </div>

              {total > 0 && (
                <>
                  <div className="h-2 overflow-hidden rounded-full bg-track-soft">
                    <div
                      className="h-full rounded-full bg-[linear-gradient(90deg,#FF5B9D,#FF3D8B)] transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="mt-1 flex flex-col gap-2">
                    {card.checklist.map((item) => (
                      <div
                        key={item.id}
                        className={`flex items-center gap-2.5 rounded-xl border border-line-input px-3 py-2 ${
                          item.done ? "bg-soft" : "bg-surface"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => void onToggleChecklistItem(item)}
                          aria-label={
                            item.done
                              ? t("markNotDone", { text: item.text })
                              : t("markDone", { text: item.text })
                          }
                          className={`flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full text-xs font-extrabold transition ${
                            item.done
                              ? "bg-bubble text-white"
                              : "border-[1.5px] border-line-strong bg-surface text-transparent hover:border-bubble"
                          }`}
                        >
                          ✓
                        </button>
                        <span
                          dir="auto"
                          className={`flex-1 break-words text-[14.5px] font-semibold leading-[1.3] ${
                            item.done ? "text-ink-mute line-through" : "text-plum"
                          }`}
                        >
                          {item.text}
                        </span>
                        <button
                          type="button"
                          onClick={() => void onDeleteChecklistItem(item.id)}
                          aria-label={t("deleteItemAria", { text: item.text })}
                          className="text-base font-extrabold leading-none text-plum-mute transition hover:text-danger"
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                </>
              )}

              <input
                dir="auto"
                value={newItem}
                onChange={(event) => setNewItem(event.target.value)}
                onKeyDown={onItemKeyDown}
                placeholder={t("addItemPlaceholder")}
                aria-label={t("addItemAria")}
                className="w-full rounded-xl bg-transparent px-1 py-1 text-[13px] font-extrabold text-bubble-deep outline-none placeholder:text-bubble-deep/80"
              />
            </div>

            {/* Comments */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2">
                <p className={SECTION_LABEL}>{t("comments")}</p>
                {card.comments.length > 0 && (
                  <span className="rounded-full bg-track-soft px-2 py-px text-[11px] font-extrabold text-plum-soft">
                    {card.comments.length}
                  </span>
                )}
              </div>

              {card.comments.length === 0 ? (
                <p className="text-[13px] font-semibold text-ink-mute">{t("noComments")}</p>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {card.comments.map((comment) => (
                    <div key={comment.id} className="flex items-start gap-2.5">
                      <div className="mt-0.5 flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full bg-[linear-gradient(180deg,#FF6FB0,#FF3D8B)] text-xs font-extrabold text-white">
                        Y
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-1.5">
                          <span className="text-[13px] font-extrabold text-plum">{t("you")}</span>
                          <span className="text-[11.5px] font-semibold text-plum-mute">
                            {timeAgo(comment.createdAt, lang)}
                          </span>
                        </div>
                        <p
                          dir="auto"
                          className="mt-0.5 break-words text-[13.5px] font-semibold leading-[1.4] text-plum"
                        >
                          {comment.text}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void onDeleteComment(comment.id)}
                        aria-label={t("deleteCommentAria")}
                        className="text-base font-extrabold leading-none text-plum-mute transition hover:text-danger"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex items-center gap-2">
                <input
                  dir="auto"
                  value={commentText}
                  onChange={(event) => setCommentText(event.target.value)}
                  onKeyDown={onCommentKeyDown}
                  placeholder={t("commentPlaceholder")}
                  aria-label={t("commentAria")}
                  className="min-w-0 flex-1 rounded-xl border border-line-input bg-soft px-3 py-2.5 text-[13.5px] font-semibold text-plum outline-none placeholder:text-placeholder focus:border-bubble"
                />
                <button
                  type="button"
                  onClick={() => void postComment()}
                  disabled={!commentText.trim() || commentBusy}
                  className="shrink-0 rounded-xl bg-[linear-gradient(90deg,#FF5B9D,#FF3D8B)] px-4 py-2.5 text-[13px] font-extrabold text-white shadow-[0_6px_12px_rgba(255,61,139,0.3)] disabled:opacity-50"
                >
                  {t("post")}
                </button>
              </div>
            </div>
          </div>

          {/* Side column */}
          <div className="flex w-full shrink-0 flex-col gap-4 md:w-[250px]">
            <div className="flex flex-col gap-2">
              <p className={SECTION_LABEL}>{t("labels")}</p>
              {selectedLabels.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {selectedLabels.map((label) => (
                    <LabelChip
                      key={label.id}
                      label={label}
                      onRemove={() => toggleLabel(label.id)}
                      removeLabelAria={t("removeLabelAria", { name: label.name })}
                    />
                  ))}
                </div>
              )}
              <div className="flex flex-col gap-0.5 rounded-[14px] border border-line-input bg-soft p-2">
                {boardLabels.length === 0 && (
                  <p className="px-1 py-1 text-xs font-semibold text-ink-mute">{t("noLabelsModal")}</p>
                )}
                {boardLabels.map((label) => {
                  const active = selectedLabelIds.includes(label.id);
                  const c = labelColor(label.color);
                  return (
                    <button
                      key={label.id}
                      type="button"
                      onClick={() => toggleLabel(label.id)}
                      className={`flex w-full items-center gap-2 rounded-[10px] px-2 py-1.5 text-start text-[13px] font-extrabold transition hover:bg-tint ${
                        active ? "bg-tint" : ""
                      }`}
                    >
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: c.dot }} />
                      <span dir="auto" className="flex-1 truncate text-plum">
                        {label.name}
                      </span>
                      {active && <span style={{ color: c.color }}>✓</span>}
                    </button>
                  );
                })}
              </div>

              {addingLabel ? (
                <div className="rounded-[14px] border border-line-input bg-surface p-2.5">
                  <input
                    autoFocus
                    dir="auto"
                    value={newLabelName}
                    onChange={(event) => setNewLabelName(event.target.value)}
                    onKeyDown={onLabelKeyDown}
                    placeholder={t("labelNamePlaceholder")}
                    aria-label={t("labelNameAria")}
                    className="w-full rounded-lg border-[1.5px] border-line-strong bg-soft px-2.5 py-1.5 text-[13px] font-bold text-plum outline-none placeholder:font-semibold placeholder:text-placeholder focus:border-bubble"
                  />
                  <div className="mt-2 flex items-center gap-1.5">
                    {LABEL_COLORS.map((c) => (
                      <button
                        key={c.key}
                        type="button"
                        onClick={() => setNewLabelColor(c.key)}
                        aria-label={t("labelColorAria", { name: COLOR_NAMES[lang][c.key] ?? c.key })}
                        title={COLOR_NAMES[lang][c.key] ?? c.key}
                        className="h-5 w-5 rounded-full transition"
                        style={{
                          background: c.dot,
                          boxShadow:
                            newLabelColor === c.key
                              ? "0 0 0 2px var(--surface), 0 0 0 3.5px var(--ink)"
                              : undefined,
                        }}
                      />
                    ))}
                  </div>
                  <div className="mt-2.5 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void createLabelInline()}
                      disabled={!newLabelName.trim() || labelBusy}
                      className="rounded-lg bg-[linear-gradient(90deg,#FF5B9D,#FF3D8B)] px-3 py-1.5 text-xs font-extrabold text-white disabled:opacity-50"
                    >
                      {t("addLabel")}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAddingLabel(false);
                        setNewLabelName("");
                      }}
                      className="text-xs font-extrabold text-plum-soft"
                    >
                      {t("cancel")}
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setAddingLabel(true)}
                  className="w-full rounded-xl border-[1.5px] border-dashed border-line-strong bg-soft px-3 py-2 text-start text-[13px] font-extrabold text-plum-soft transition hover:bg-tint"
                >
                  {t("newLabel")}
                </button>
              )}
            </div>

            <div className="flex flex-col gap-2">
              <p className={SECTION_LABEL}>{t("dueDate")}</p>
              <div className="flex items-center gap-2 rounded-[14px] border border-line-input bg-soft px-3 py-2">
                <span className="text-sm">📅</span>
                <input
                  type="date"
                  value={dueDate ?? ""}
                  onChange={(event) => setDueDate(event.target.value || null)}
                  aria-label={t("dueDateAria")}
                  style={dateInputStyle}
                  className="min-w-0 flex-1 bg-transparent text-sm font-extrabold text-plum outline-none"
                />
                {dueDate && (
                  <button
                    type="button"
                    onClick={() => setDueDate(null)}
                    aria-label={t("clearDue")}
                    className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full bg-track-soft text-xs font-extrabold text-plum-soft"
                  >
                    ×
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {quickDues.map((option) => (
                  <button
                    key={option.days}
                    type="button"
                    onClick={() => setDueDate(addDaysISO(option.days))}
                    className="rounded-full bg-tint px-2.5 py-1 text-xs font-extrabold text-pink-ink transition hover:brightness-95"
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <p className={SECTION_LABEL}>{t("priority")}</p>
              <div className="flex gap-1.5">
                {PRIORITIES.map((p) => {
                  const selected = priority === p;
                  const label =
                    p === "high" ? t("prioHigh") : p === "medium" ? t("prioMedium") : t("prioLow");
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPriority(selected ? null : p)}
                      aria-pressed={selected}
                      className="flex-1 rounded-xl px-2 py-2 text-[13px] font-extrabold transition"
                      style={
                        selected
                          ? { ...priorityStyle(p), boxShadow: `0 0 0 1.5px var(--prio-${p}-ring)` }
                          : {
                              background: "var(--surface-soft)",
                              color: "var(--ink-mute)",
                              boxShadow: "inset 0 0 0 1px var(--line-input)",
                            }
                      }
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              onClick={() => void saveAsTemplate()}
              disabled={templateBusy}
              className="w-full rounded-xl border-[1.5px] border-dashed border-line-strong bg-soft px-3 py-2.5 text-center text-[13px] font-extrabold text-plum-soft transition hover:bg-tint disabled:opacity-50"
            >
              {t("saveAsTemplate")}
            </button>
          </div>
        </div>

        {/* Footer */}
        <div className="mt-7 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={() => void onArchive()}
              className="text-[14px] font-extrabold text-plum-soft hover:underline"
            >
              {t("archiveCard")}
            </button>
            <button
              type="button"
              onClick={handleDelete}
              className="text-[14px] font-extrabold text-danger hover:underline"
            >
              {confirmingDelete ? t("reallyDelete") : t("deleteCard")}
            </button>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl bg-tint px-4 py-2.5 text-[14px] font-extrabold text-plum transition hover:brightness-95"
            >
              {t("cancel")}
            </button>
            <button
              type="submit"
              disabled={!title.trim() || saving}
              className="rounded-xl bg-[linear-gradient(90deg,#FF5B9D,#FF3D8B)] px-5 py-2.5 text-[14px] font-extrabold text-white shadow-[0_8px_16px_rgba(255,61,139,0.3)] transition hover:brightness-105 disabled:opacity-50"
            >
              {saving ? t("saving") : t("saveChanges")}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
