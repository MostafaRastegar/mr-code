"use client";

import { useEffect } from "react";
import { useI18n } from "@/lib/i18n";

type Props = {
  title: string;
  body: string;
  confirmLabel: string;
  onCancel: () => void;
  onConfirm: () => void;
};

export default function ConfirmDialog({ title, body, confirmLabel, onCancel, onConfirm }: Props) {
  const { t } = useI18n();

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onCancel();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onCancel]);

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center overflow-y-auto bg-[#3D1B2E]/55 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="w-full max-w-[560px] rounded-[24px] bg-surface px-5 py-6 text-center shadow-[var(--shadow-modal)] sm:rounded-[30px] sm:px-8 sm:py-8"
      >
        <div className="mx-auto flex h-[76px] w-[76px] items-center justify-center rounded-full bg-note text-[30px]">
          🗑️
        </div>
        <h2 className="mt-4 font-display text-[22px] font-semibold text-plum sm:text-[28px]">{title}</h2>
        <p className="mx-auto mt-3 max-w-[450px] text-[15px] font-semibold leading-[1.55] text-plum-soft">
          {body}
        </p>
        <div className="mt-6 flex gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="h-12 flex-1 rounded-[14px] bg-tint text-[15px] font-extrabold text-plum transition hover:brightness-95"
          >
            {t("keepIt")}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="h-12 flex-1 rounded-[14px] bg-[#F0435C] text-[15px] font-extrabold text-white shadow-[0_8px_16px_rgba(240,67,92,0.3)] transition hover:brightness-105"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
