import type { Lang } from "./types";

export type DueState = "none" | "overdue" | "today" | "upcoming";

export function toISODate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function todayISO(): string {
  return toISODate(new Date());
}

export function addDaysISO(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return toISODate(d);
}

export function parseISODate(iso: string): Date {
  return new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
}

export function dueState(dueDate: string | null): DueState {
  if (!dueDate) return "none";
  const today = todayISO();
  if (dueDate < today) return "overdue";
  if (dueDate === today) return "today";
  return "upcoming";
}

function localeOf(lang: Lang): string {
  return lang === "fa" ? "fa-IR" : "en-US";
}

export function formatShortDate(iso: string, lang: Lang): string {
  const d = parseISODate(iso);
  const options: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" };
  if (d.getFullYear() !== new Date().getFullYear()) options.year = "numeric";
  return new Intl.DateTimeFormat(localeOf(lang), options).format(d);
}

export function formatArchived(timestamp: number, lang: Lang): string {
  return new Intl.DateTimeFormat(localeOf(lang), { month: "short", day: "numeric" }).format(
    new Date(timestamp)
  );
}

export function timeAgo(timestamp: number, lang: Lang): string {
  const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  const n = (value: number) => (lang === "fa" ? value.toLocaleString("fa-IR") : String(value));

  if (seconds < 60) return lang === "fa" ? "همین حالا" : "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    if (lang === "fa") return `${n(minutes)} دقیقه پیش`;
    return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    if (lang === "fa") return `${n(hours)} ساعت پیش`;
    return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  }
  const days = Math.floor(hours / 24);
  if (lang === "fa") return `${n(days)} روز پیش`;
  return `${days} day${days === 1 ? "" : "s"} ago`;
}
