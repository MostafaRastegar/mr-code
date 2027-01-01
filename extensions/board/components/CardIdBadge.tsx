"use client";

import { useEffect, useRef, useState } from "react";
import type { MouseEvent, PointerEvent } from "react";
import { useI18n } from "@/lib/i18n";

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall back to execCommand below
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

export function CardIdBadge({
  shortId,
  size = "sm",
}: {
  shortId: string;
  size?: "sm" | "md";
}) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  if (!shortId) return null;

  async function handleCopy(event: MouseEvent<HTMLButtonElement>) {
    event.preventDefault();
    event.stopPropagation();
    const ok = await copyToClipboard(shortId);
    if (!ok) return;
    setCopied(true);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      setCopied(false);
      timerRef.current = null;
    }, 1600);
  }

  function stopDrag(event: PointerEvent<HTMLButtonElement>) {
    event.stopPropagation();
  }

  const sizing =
    size === "md"
      ? "gap-1.5 px-2.5 py-1 text-[12.5px]"
      : "gap-1 px-1.5 py-[2px] text-[10.5px]";
  const buttonSizing = size === "md" ? "h-5 w-5 text-[11px]" : "h-4 w-4 text-[9.5px]";

  return (
    <span
      title={t("cardId")}
      style={{ background: "var(--chip-bg)", color: "var(--chip-ink)" }}
      className={`inline-flex items-center rounded-full font-mono font-extrabold tracking-wide ${sizing}`}
    >
      <span>{shortId}</span>
      <button
        type="button"
        onPointerDown={stopDrag}
        onMouseDown={stopDrag}
        onClick={handleCopy}
        title={copied ? t("cardIdCopied") : t("copyCardId")}
        aria-label={copied ? t("cardIdCopied") : t("copyCardId")}
        className={`inline-flex items-center justify-center rounded-full bg-white/70 font-sans leading-none text-plum transition hover:brightness-95 ${buttonSizing}`}
      >
        {copied ? "✓" : "⧉"}
      </button>
    </span>
  );
}
