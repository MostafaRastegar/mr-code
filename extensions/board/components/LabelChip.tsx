import type { Label } from "@/lib/types";
import { labelColor } from "@/lib/theme";

type Props = {
  label: Label;
  size?: "sm" | "md";
  onRemove?: () => void;
  removeLabelAria?: string;
};

export function LabelChip({ label, size = "md", onRemove, removeLabelAria }: Props) {
  const c = labelColor(label.color);
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full font-extrabold ${
        size === "sm" ? "px-2 py-[3px] text-[11px]" : "px-2.5 py-1 text-xs"
      }`}
      style={{ background: c.bg, color: c.color }}
    >
      <bdi>{label.name}</bdi>
      {onRemove && (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onRemove();
          }}
          aria-label={removeLabelAria ?? `Remove label ${label.name}`}
          className="leading-none opacity-70 transition hover:opacity-100"
        >
          ×
        </button>
      )}
    </span>
  );
}
