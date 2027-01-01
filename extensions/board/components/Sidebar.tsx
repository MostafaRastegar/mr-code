"use client";

import type { Board, BoardSummary } from "@/lib/types";
import { listColor } from "@/lib/theme";
import { useI18n } from "@/lib/i18n";

type Props = {
  boards: BoardSummary[];
  board: Board | null;
  onSelectBoard: (id: string) => void;
  onNewBoard: () => void;
};

export default function Sidebar({ boards, board, onSelectBoard, onNewBoard }: Props) {
  const { t } = useI18n();

  return (
    <aside className="flex h-full w-[264px] shrink-0 flex-col justify-between gap-4 bg-surface px-[18px] py-[22px]">
      <div className="flex min-h-0 flex-1 flex-col gap-[18px] overflow-y-auto">
        <div className="flex items-center gap-2.5">
          <div className="flex h-[38px] w-[38px] items-center justify-center rounded-xl bg-[linear-gradient(180deg,#FF6FB0,#FF3D8B)] font-display text-[21px] font-bold text-white">
            M
          </div>
          <span className="font-display text-2xl font-semibold text-plum">mrc-board</span>
        </div>

        <p className="text-[11px] font-extrabold tracking-[0.12em] text-plum-mute">{t("workspace")}</p>

        <nav className="flex flex-col gap-2">
          {boards.map((b) => {
            const active = board?.id === b.id;
            return (
              <button
                key={b.id}
                type="button"
                onClick={() => onSelectBoard(b.id)}
                className={
                  active
                    ? "flex items-center justify-between gap-2 rounded-[14px] bg-[linear-gradient(90deg,#FF5B9D,#FF3D8B)] px-3.5 py-3 text-start shadow-[0_8px_16px_rgba(255,61,139,0.25)]"
                    : "flex items-center justify-between gap-2 rounded-[14px] px-3.5 py-3 text-start transition hover:bg-tint"
                }
              >
                <span
                  dir="auto"
                  className={`truncate text-[15px] font-extrabold ${active ? "text-white" : "text-plum"}`}
                >
                  {b.title}
                </span>
                <span
                  className={
                    active
                      ? "rounded-full bg-white/20 px-2 py-0.5 text-xs font-extrabold text-white"
                      : "rounded-full bg-tint px-2 py-0.5 text-xs font-extrabold text-plum-mute"
                  }
                >
                  {b.cardCount}
                </span>
              </button>
            );
          })}
          {boards.length === 0 && (
            <p className="rounded-[14px] bg-tint px-3.5 py-3 text-[13px] font-semibold text-plum-mute">
              {t("noBoardsYet")}
            </p>
          )}
        </nav>

        <button
          type="button"
          onClick={onNewBoard}
          className="rounded-[14px] bg-tint px-3.5 py-2.5 text-start text-[14px] font-bold text-bubble-deep transition hover:brightness-95"
        >
          {t("newBoard")}
        </button>

        {board && board.columns.length > 0 && (
          <>
            <p className="text-[11px] font-extrabold tracking-[0.12em] text-plum-mute">
              {t("listsInThisBoard")}
            </p>
            <div className="flex flex-col gap-1">
              {board.columns.map((col, i) => (
                <div key={col.id} className="flex items-center gap-2 px-3 py-2">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ background: listColor(i).dot }}
                  />
                  <span dir="auto" className="flex-1 truncate text-sm font-bold text-plum">
                    {col.title}
                  </span>
                  <span className="text-xs font-extrabold text-plum-mute">{col.cards.length}</span>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      <div className="flex shrink-0 flex-col gap-3.5">
        <div className="rounded-[18px] bg-tip p-3.5">
          <p className="text-xs font-extrabold text-tip-title">{t("sidebarTipTitle")}</p>
          <p className="mt-1 text-[13px] font-semibold leading-[1.4] text-tip-ink">
            {t("sidebarTipText")}
          </p>
        </div>
        <div className="h-px bg-line" />
        <div className="flex items-center gap-2.5">
          <div className="flex h-[38px] w-[38px] items-center justify-center rounded-full bg-[#9B6BFF] text-[15px] font-extrabold text-white">
            Y
          </div>
          <div>
            <p className="text-sm font-extrabold leading-tight text-plum">{t("you")}</p>
            <p className="text-xs font-semibold text-plum-mute">{t("personalSpace")}</p>
          </div>
        </div>
      </div>
    </aside>
  );
}
