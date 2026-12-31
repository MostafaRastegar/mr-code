import type { Priority } from "./types";

export type ListColor = {
  bg: string;
  dot: string;
  accent: string;
};

// Pastel list colours, cycled by list order. Values live in globals.css so
// both light and dark themes can swap them.
export const LIST_COLORS: ListColor[] = Array.from({ length: 6 }, (_, i) => ({
  bg: `var(--list-${i}-bg)`,
  dot: `var(--list-${i}-dot)`,
  accent: `var(--list-${i}-accent)`,
}));

export function listColor(index: number): ListColor {
  return LIST_COLORS[((index % LIST_COLORS.length) + LIST_COLORS.length) % LIST_COLORS.length];
}

export type LabelColor = {
  key: string;
  bg: string;
  color: string;
  dot: string;
};

export const LABEL_COLORS: LabelColor[] = ["pink", "purple", "yellow", "mint", "sky", "peach"].map(
  (key) => ({
    key,
    bg: `var(--label-${key}-bg)`,
    color: `var(--label-${key}-ink)`,
    dot: `var(--label-${key}-ink)`,
  })
);

export function labelColor(key: string): LabelColor {
  return LABEL_COLORS.find((c) => c.key === key) ?? LABEL_COLORS[0];
}

export const PRIORITIES: Priority[] = ["low", "medium", "high"];

export function priorityStyle(priority: Priority): { background: string; color: string } {
  return {
    background: `var(--prio-${priority}-bg)`,
    color: `var(--prio-${priority}-ink)`,
  };
}
