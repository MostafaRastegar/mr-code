"use client";

import type { FormEvent } from "react";
import { useI18n } from "@/lib/i18n";

export function Illustration() {
  return (
    <div className="relative h-[182px] w-[250px] shrink-0 sm:h-[220px] sm:w-[300px]">
      <div className="absolute left-1/2 top-1/2 h-[220px] w-[300px] origin-center -translate-x-1/2 -translate-y-1/2 scale-[0.82] sm:scale-100">
        <div className="absolute left-[55px] top-[14px] h-[190px] w-[190px] rounded-full bg-[#FFD1E3]" />
        <div className="absolute left-[22px] top-[158px] h-11 w-11 rounded-full bg-[#FFD166]" />
        <div className="absolute left-[246px] top-[34px] h-7 w-7 rounded-full bg-[#9B6BFF]" />
        <span className="absolute left-[244px] top-[136px] rotate-12 font-sans text-[44px] leading-none text-[#6FE3B0]">
          ★
        </span>
        <div className="absolute left-[100px] top-[68px] h-24 w-[120px] rotate-[9deg] rounded-[22px] bg-white/70" />
        <div className="absolute left-[84px] top-[58px] flex h-[102px] w-[132px] -rotate-[7deg] items-center justify-center rounded-3xl bg-white shadow-[0_14px_28px_rgba(176,17,90,0.22)]">
          <div className="flex h-[52px] w-[52px] items-center justify-center rounded-full bg-[linear-gradient(180deg,#FF6FB0,#FF3D8B)] pb-1 font-display text-[28px] font-semibold text-white">
            +
          </div>
        </div>
      </div>
    </div>
  );
}

type ComposerProps = {
  draft: string;
  onDraft: (value: string) => void;
  onSubmit: (event: FormEvent) => void;
  onCancel: () => void;
  submitLabel: string;
  placeholder: string;
};

export function ListComposer({
  draft,
  onDraft,
  onSubmit,
  onCancel,
  submitLabel,
  placeholder,
}: ComposerProps) {
  const { t } = useI18n();
  return (
    <form
      onSubmit={onSubmit}
      className="w-full max-w-[340px] rounded-2xl bg-[var(--glass-strong)] p-3.5 shadow-[0_12px_24px_rgba(194,24,91,0.18)] ring-2 ring-[#FF7FB5] sm:p-4"
    >
      <input
        autoFocus
        dir="auto"
        value={draft}
        onChange={(event) => onDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") onCancel();
        }}
        placeholder={placeholder}
        aria-label={t("listNameAria")}
        className="w-full rounded-xl border-[1.5px] border-line-strong bg-soft px-3 py-2.5 text-[15px] font-bold text-plum outline-none placeholder:font-semibold placeholder:text-placeholder focus:border-bubble"
      />
      <div className="mt-2.5 flex items-center gap-2.5">
        <button
          type="submit"
          disabled={!draft.trim()}
          className="rounded-[11px] bg-[linear-gradient(90deg,#FF5B9D,#FF3D8B)] px-4 py-2 text-[13px] font-extrabold text-white shadow-[0_6px_12px_rgba(255,61,139,0.3)] disabled:opacity-50"
        >
          {submitLabel}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="text-[13px] font-extrabold text-plum-soft"
        >
          {t("cancel")}
        </button>
      </div>
    </form>
  );
}

export function NoBoard({ onCreate }: { onCreate: () => void }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 px-1 py-6 text-center sm:gap-4 sm:py-10">
      <Illustration />
      <h2 className="font-display text-2xl font-semibold text-plum sm:text-[32px]">{t("noBoardTitle")}</h2>
      <p className="max-w-[480px] text-[15px] font-medium leading-[1.55] text-plum-soft sm:text-base">
        {t("noBoardBody")}
      </p>
      <button
        type="button"
        onClick={onCreate}
        className="rounded-2xl bg-[linear-gradient(90deg,#FF5B9D,#FF3D8B)] px-5 py-3 font-display text-[15px] font-semibold text-white shadow-[0_12px_24px_rgba(255,61,139,0.35)] transition hover:brightness-105 sm:px-6 sm:py-3.5 sm:text-[17px]"
      >
        {t("createFirstBoard")}
      </button>
      <p className="text-[13px] font-semibold text-plum-mute">{t("noBoardHint")}</p>
    </div>
  );
}

type EmptyBoardProps = {
  adding: boolean;
  draft: string;
  onDraft: (value: string) => void;
  onSubmit: (event: FormEvent) => void;
  onStart: () => void;
  onCancel: () => void;
};

export function EmptyBoard({ adding, draft, onDraft, onSubmit, onStart, onCancel }: EmptyBoardProps) {
  const { t } = useI18n();
  const lines = t("emptyBoardBody").split("\n");
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 px-1 py-6 text-center sm:gap-4 sm:py-10">
      <Illustration />
      <h2 className="font-display text-2xl font-semibold text-plum sm:text-[32px]">{t("emptyBoardTitle")}</h2>
      <p className="max-w-[480px] text-[15px] font-medium leading-[1.55] text-plum-soft sm:text-base">
        {lines.map((line, i) => (
          <span key={i}>
            {i > 0 && <br />}
            {line}
          </span>
        ))}
      </p>
      {adding ? (
        <ListComposer
          draft={draft}
          onDraft={onDraft}
          onSubmit={onSubmit}
          onCancel={onCancel}
          submitLabel={t("addFirstList")}
          placeholder={t("composerFirstPlaceholder")}
        />
      ) : (
        <>
          <button
            type="button"
            onClick={onStart}
            className="rounded-2xl bg-[linear-gradient(90deg,#FF5B9D,#FF3D8B)] px-5 py-3 font-display text-[15px] font-semibold text-white shadow-[0_12px_24px_rgba(255,61,139,0.35)] transition hover:brightness-105 sm:px-6 sm:py-3.5 sm:text-[17px]"
          >
            {t("addFirstList")}
          </button>
          <p className="text-[13px] font-semibold text-plum-mute">{t("emptyBoardHint")}</p>
        </>
      )}
    </div>
  );
}
