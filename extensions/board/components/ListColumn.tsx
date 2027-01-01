"use client";

import { useEffect, useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";
import { useDroppable } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import type { Card, CardTemplate, Column } from "@/lib/types";
import { listColor } from "@/lib/theme";
import { CARD_PAGE_SIZE } from "@/lib/constants";
import { useI18n } from "@/lib/i18n";
import SortableCard from "./CardItem";

type Props = {
  column: Column;
  index: number;
  cards: Card[];
  total: number;
  filtering: boolean;
  templates: CardTemplate[];
  autoAddSignal: number;
  onAddCard: (columnId: string, title: string) => Promise<void> | void;
  onLoadOlder: (columnId: string) => Promise<void> | void;
  onRenameColumn: (columnId: string, title: string) => Promise<void> | void;
  onDeleteColumn: (column: Column) => void;
  onOpenCard: (card: Card) => void;
  onUseTemplate: (templateId: string, columnId: string) => Promise<void> | void;
  onDeleteTemplate: (templateId: string) => Promise<void> | void;
};

export default function ListColumn({
  column,
  index,
  cards,
  total,
  filtering,
  templates,
  autoAddSignal,
  onAddCard,
  onLoadOlder,
  onRenameColumn,
  onDeleteColumn,
  onOpenCard,
  onUseTemplate,
  onDeleteTemplate,
}: Props) {
  const color = listColor(index);
  const { t } = useI18n();

  const [menuOpen, setMenuOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [titleDraft, setTitleDraft] = useState(column.title);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);

  async function loadOlder() {
    if (loadingOlder) return;
    setLoadingOlder(true);
    try {
      await onLoadOlder(column.id);
    } finally {
      setLoadingOlder(false);
    }
  }

  const hiddenCount = !filtering && total > cards.length ? total - cards.length : 0;
  const olderBatch = Math.min(CARD_PAGE_SIZE, hiddenCount);

  const { setNodeRef, isOver } = useDroppable({
    id: column.id,
    data: { type: "column" },
  });

  // The "n" shortcut asks the first list to open its quick-add composer.
  useEffect(() => {
    if (autoAddSignal > 0) {
      setTemplatesOpen(false);
      setAdding(true);
    }
  }, [autoAddSignal]);

  function startRename() {
    setMenuOpen(false);
    setTitleDraft(column.title);
    setRenaming(true);
  }

  function submitRename(event: FormEvent) {
    event.preventDefault();
    const title = titleDraft.trim();
    setRenaming(false);
    if (title && title !== column.title) void onRenameColumn(column.id, title);
  }

  async function submitCard(event?: FormEvent) {
    event?.preventDefault();
    const title = draft.trim();
    if (!title) return;
    setAdding(false);
    setDraft("");
    await onAddCard(column.id, title);
  }

  function cancelAdding() {
    setAdding(false);
    setDraft("");
  }

  function onDraftKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void submitCard();
    } else if (event.key === "Escape") {
      event.preventDefault();
      cancelAdding();
    }
  }

  return (
    <section
      className="relative flex min-h-[440px] w-[calc(100vw-44px)] max-w-[340px] flex-none snap-center flex-col gap-3 rounded-3xl p-4 sm:min-h-[540px] sm:w-auto sm:min-w-[256px] sm:max-w-[380px] sm:flex-1 sm:snap-align-none"
      style={{ background: color.bg }}
    >
      {/* List header */}
      <div className="relative flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: color.dot }} />
          {renaming ? (
            <form onSubmit={submitRename} className="min-w-0">
              <input
                autoFocus
                dir="auto"
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onFocus={(e) => e.currentTarget.select()}
                onBlur={() => setRenaming(false)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setRenaming(false);
                }}
                aria-label={t("listNameAria")}
                className="w-[150px] max-w-full rounded-lg bg-[var(--glass-strong)] px-2 py-0.5 font-display text-xl font-semibold text-plum outline-none ring-2 ring-bubble"
              />
            </form>
          ) : (
            <h2 dir="auto" className="truncate font-display text-xl font-semibold text-plum">
              {column.title}
            </h2>
          )}
          <span
            className="rounded-full px-2.5 py-0.5 text-xs font-extrabold"
            style={{ background: "var(--list-count-bg)", color: "var(--list-count-ink)" }}
          >
            {filtering ? cards.length : total}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          aria-label={t("listMenuAria", { title: column.title })}
          className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full text-base font-extrabold transition hover:brightness-95"
          style={{ background: "var(--list-menu-bg)", color: "var(--list-count-ink)" }}
        >
          ⋯
        </button>

        {menuOpen && (
          <>
            <div className="fixed inset-0 z-10" onClick={() => setMenuOpen(false)} />
            <div className="absolute end-0 top-9 z-20 w-44 rounded-2xl bg-surface p-1.5 shadow-[var(--shadow-pop)] ring-1 ring-black/5">
              <button
                type="button"
                onClick={startRename}
                className="block w-full rounded-xl px-3 py-2 text-start text-sm font-bold text-plum hover:bg-tint"
              >
                {t("renameList")}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onDeleteColumn(column);
                }}
                className="block w-full rounded-xl px-3 py-2 text-start text-sm font-bold text-danger hover:bg-tint"
              >
                {t("deleteList")}
              </button>
            </div>
          </>
        )}
      </div>

      {/* Cards */}
      <SortableContext items={cards.map((card) => card.id)} strategy={verticalListSortingStrategy}>
        <div
          ref={setNodeRef}
          className={`flex min-h-[80px] flex-1 flex-col gap-3 rounded-2xl transition-colors ${
            isOver && !filtering ? "bg-white/25" : ""
          }`}
        >
          {hiddenCount > 0 && (
            <button
              type="button"
              onClick={() => void loadOlder()}
              disabled={loadingOlder}
              className="w-full rounded-xl border border-dashed border-line-strong bg-[var(--glass)] px-3 py-2 text-[12.5px] font-extrabold text-pink-ink transition hover:bg-[var(--glass-strong)] disabled:opacity-60"
            >
              {loadingOlder ? t("loadingOlder") : t("loadOlder", { n: olderBatch })}
            </button>
          )}

          {cards.map((card) => (
            <SortableCard key={card.id} card={card} onOpen={onOpenCard} disabled={filtering} />
          ))}

          {cards.length === 0 &&
            !adding &&
            (filtering ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-1 rounded-[18px] border-[1.5px] border-dashed border-line-strong bg-[var(--glass)] px-4 py-8 text-center">
                <p className="text-[13px] font-extrabold text-note-ink">{t("noMatches")}</p>
                <p className="text-[11.5px] font-semibold text-ink-mute">{t("noMatchesHint")}</p>
              </div>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 py-8 text-center">
                <div className="flex h-16 w-16 items-center justify-center rounded-full bg-[var(--glass-strong)] text-[28px]">
                  💗
                </div>
                <p className="text-base font-extrabold text-plum">{t("noCardsYet")}</p>
                <p className="max-w-[230px] text-[13px] font-medium leading-[1.45] text-plum-soft">
                  {t("noCardsHint")}
                </p>
                <button
                  type="button"
                  onClick={() => setAdding(true)}
                  className="mt-1 rounded-xl bg-surface px-4 py-2.5 text-[13px] font-extrabold text-bubble-deep shadow-[var(--shadow-soft)] transition hover:brightness-95"
                >
                  {t("addCard")}
                </button>
              </div>
            ))}
        </div>
      </SortableContext>

      {/* Quick add card */}
      {adding ? (
        <form
          onSubmit={submitCard}
          className="shrink-0 rounded-[18px] bg-surface p-3.5 shadow-[0_12px_24px_rgba(194,24,91,0.2)] ring-2 ring-bubble"
        >
          <textarea
            autoFocus
            dir="auto"
            rows={2}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onDraftKeyDown}
            placeholder={t("cardTitlePlaceholder")}
            aria-label={t("cardTitleAria")}
            className="w-full resize-none rounded-xl border-[1.5px] border-line-strong bg-soft px-3 py-2.5 text-[15px] font-bold leading-snug text-plum outline-none placeholder:font-semibold placeholder:text-placeholder focus:border-bubble"
          />
          <div className="mt-2.5 flex items-center gap-2.5">
            <button
              type="submit"
              disabled={!draft.trim()}
              className="rounded-[11px] bg-[linear-gradient(90deg,#FF5B9D,#FF3D8B)] px-4 py-2 text-[13px] font-extrabold text-white shadow-[0_6px_12px_rgba(255,61,139,0.3)] disabled:opacity-50"
            >
              {t("addCardSubmit")}
            </button>
            <button
              type="button"
              onClick={cancelAdding}
              className="text-[13px] font-extrabold text-plum-soft"
            >
              {t("cancel")}
            </button>
          </div>
          <p className="mt-2 text-xs font-semibold text-tip-title">{t("quickAddHint")}</p>
        </form>
      ) : (
        <div className="relative flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="flex-1 rounded-xl bg-[var(--list-add-bg)] px-3 py-2.5 text-start text-[14px] font-extrabold transition hover:bg-[var(--list-add-bg-hover)]"
            style={{ color: color.accent }}
          >
            {t("addCard")}
          </button>
          <button
            type="button"
            onClick={() => setTemplatesOpen((v) => !v)}
            aria-label={t("templatesAria")}
            aria-expanded={templatesOpen}
            className={`shrink-0 rounded-xl bg-surface px-3 py-2.5 text-[13px] font-extrabold text-pink-ink shadow-[var(--shadow-soft)] transition hover:brightness-105 ${
              templatesOpen ? "ring-[1.5px] ring-bubble" : ""
            }`}
          >
            {t("templates")}
          </button>

          {templatesOpen && (
            <>
              <div className="fixed inset-0 z-20" onClick={() => setTemplatesOpen(false)} />
              <div
                role="dialog"
                aria-label={t("templatesAria")}
                className="absolute bottom-[calc(100%+10px)] end-0 z-30 w-[310px] max-w-[calc(100vw-48px)] rounded-[20px] bg-surface p-2 shadow-[var(--shadow-pop)] ring-1 ring-black/5"
              >
                <div className="flex items-center justify-between px-2 pb-1 pt-1.5">
                  <span className="text-[11px] font-extrabold tracking-[0.12em] text-plum-mute">
                    {t("templatesTitle")}
                  </span>
                  <span className="text-[11.5px] font-semibold text-ink-mute">
                    {t("templatesSub")}
                  </span>
                </div>

                {templates.length === 0 && (
                  <p className="px-2 py-2 text-xs font-semibold text-ink-mute">
                    {t("templatesEmpty")}
                  </p>
                )}

                {templates.map((template) => (
                  <div
                    key={template.id}
                    className="flex items-center gap-2 rounded-xl px-2 py-2 transition hover:bg-tint"
                  >
                    <div className="min-w-0 flex-1">
                      <p dir="auto" className="truncate text-[13.5px] font-extrabold text-plum">
                        {template.title}
                      </p>
                      {template.description && (
                        <p dir="auto" className="truncate text-[11.5px] font-semibold text-ink-mute">
                          {template.description}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setTemplatesOpen(false);
                        void onUseTemplate(template.id, column.id);
                      }}
                      className="shrink-0 rounded-[9px] bg-[linear-gradient(90deg,#FF5B9D,#FF3D8B)] px-3 py-1.5 text-xs font-extrabold text-white shadow-[0_4px_10px_rgba(255,61,139,0.3)] transition hover:brightness-105"
                    >
                      {t("templateUse")}
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDeleteTemplate(template.id)}
                      aria-label={t("deleteTemplateAria", { title: template.title })}
                      className="shrink-0 text-base font-extrabold leading-none text-plum-mute transition hover:text-danger"
                    >
                      ×
                    </button>
                  </div>
                ))}

                <div className="mt-1 h-px bg-line" />
                <p className="px-2 pb-1 pt-2 text-[12px] font-semibold text-ink-mute">
                  {t("templatesFooter")}
                </p>
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
