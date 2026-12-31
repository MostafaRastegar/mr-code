"use client";

import { useEffect } from "react";
import type { ArchivedCard } from "@/lib/types";
import { formatArchived } from "@/lib/dates";
import { useI18n } from "@/lib/i18n";
import { LabelChip } from "./LabelChip";

type Props = {
  archived: ArchivedCard[];
  onClose: () => void;
  onRestore: (card: ArchivedCard) => void;
  onDeleteForever: (card: ArchivedCard) => void;
};

export default function ArchiveDrawer({ archived, onClose, onRestore, onDeleteForever }: Props) {
  const { lang, t } = useI18n();

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[70] flex justify-end bg-[#3D1B2E]/55"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={t("archive")}
        className="flex h-full w-full max-w-[480px] flex-col gap-3.5 overflow-y-auto rounded-s-[28px] bg-soft px-4 pb-5 pt-6 shadow-[0_0_60px_rgba(0,0,0,0.3)] sm:rounded-s-[32px] sm:px-6 sm:pb-6 sm:pt-7"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-tint text-xl">
              🗄️
            </div>
            <h2 className="font-display text-[24px] font-semibold leading-tight text-plum sm:text-[28px]">
              {t("archive")}
            </h2>
            <span className="rounded-full bg-pink-chip px-2.5 py-0.5 text-xs font-extrabold text-pink-chip-ink">
              {archived.length}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("closeArchive")}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-surface text-[15px] font-extrabold text-plum shadow-[var(--shadow-soft)] transition hover:bg-tint"
          >
            ✕
          </button>
        </div>

        <p className="text-[13.5px] font-semibold leading-[1.5] text-ink-subtitle">
          {t("archiveSubtitle")}
        </p>

        <div className="h-px bg-line" />

        {archived.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 py-10 text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-tint text-[28px]">
              🗄️
            </div>
            <p className="text-base font-extrabold text-plum">{t("nothingArchived")}</p>
            <p className="max-w-[300px] text-[13px] font-medium leading-[1.45] text-plum-soft">
              {t("nothingArchivedHint")}
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {archived.map((card) => (
              <div
                key={card.id}
                className="rounded-[18px] bg-card p-4 shadow-[var(--shadow-card)]"
              >
                {card.labels.length > 0 && (
                  <div className="mb-2 flex flex-wrap gap-1.5">
                    {card.labels.map((label) => (
                      <LabelChip key={label.id} label={label} size="sm" />
                    ))}
                  </div>
                )}
                <p dir="auto" className="break-words text-base font-extrabold leading-[1.3] text-plum">
                  {card.title}
                </p>
                <p className="mt-1 text-[12.5px] font-semibold text-ink-subtitle">
                  {t("archivedFrom", {
                    list: card.columnTitle,
                    date: formatArchived(card.archivedAt ?? card.updatedAt, lang),
                  })}
                </p>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onRestore(card)}
                    className="rounded-[10px] bg-tint px-3 py-1.5 text-[13px] font-extrabold text-pink-ink transition hover:brightness-95"
                  >
                    {t("restore")}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteForever(card)}
                    className="text-[12.5px] font-extrabold text-danger hover:underline"
                  >
                    {t("deleteForever")}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="mt-auto flex items-center gap-2 rounded-2xl bg-note px-3.5 py-3.5">
          <span className="text-sm">💡</span>
          <p className="text-[13px] font-semibold leading-[1.4] text-note-ink">{t("archiveHint")}</p>
        </div>
      </aside>
    </div>
  );
}
