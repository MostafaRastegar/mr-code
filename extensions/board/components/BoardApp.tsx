"use client";

import { useEffect, useRef, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  closestCorners,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import type { DragEndEvent, DragStartEvent } from "@dnd-kit/core";
import { arrayMove } from "@dnd-kit/sortable";
import type {
  ArchivedCard,
  Board,
  BoardMeta,
  BoardPayload,
  BoardSummary,
  Card,
  CardSearchResult,
  ChecklistItem,
  Column,
  Label,
  Lang,
  Priority,
} from "@/lib/types";
import { labelColor } from "@/lib/theme";
import { CARD_PAGE_SIZE } from "@/lib/constants";
import { todayISO } from "@/lib/dates";
import { I18nProvider, translate } from "@/lib/i18n";
import type { Translate } from "@/lib/i18n";
import Sidebar from "./Sidebar";
import ListColumn from "./ListColumn";
import { CardContent } from "./CardItem";
import CardModal from "./CardModal";
import ConfirmDialog from "./ConfirmDialog";
import ArchiveDrawer from "./ArchiveDrawer";
import { EmptyBoard, ListComposer, NoBoard } from "./EmptyStates";

type Props = {
  initialBoards: BoardSummary[];
  initialBoard: Board | null;
  initialArchived: ArchivedCard[];
};

type ConfirmState = {
  title: string;
  body: string;
  confirmLabel: string;
  action: () => Promise<void>;
};

type ToastState = {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  timeout?: number;
};

type DueFilter = "all" | "overdue" | "today" | "upcoming" | "none";

const DUE_FILTERS: DueFilter[] = ["all", "overdue", "today", "upcoming", "none"];

const AUTO_ARCHIVE_OPTIONS = [7, 14, 30, 60];

// A small fingerprint of what the board looks like from the outside, used to
// decide whether the 4s poll needs to re-fetch the full board payload.
function metaKey(m: {
  updatedAt: number;
  totalCards: number;
  archivedCount: number;
  columns: { id: string; total: number }[];
}) {
  return JSON.stringify([
    m.updatedAt,
    m.totalCards,
    m.archivedCount,
    m.columns.map((c) => [c.id, c.total]),
  ]);
}

function boardMetaKey(board: Board, archivedCount: number) {
  const columns = board.columns.map((c) => ({ id: c.id, total: c.total ?? c.cards.length }));
  return metaKey({
    updatedAt: board.updatedAt,
    totalCards: board.totalCards ?? columns.reduce((n, c) => n + c.total, 0),
    archivedCount,
    columns,
  });
}

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json" },
    ...init,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(
      data && typeof data.error === "string" && data.error ? data.error : "Something went wrong"
    );
  }
  return data as T;
}

export default function BoardApp({ initialBoards, initialBoard, initialArchived }: Props) {
  const [boards, setBoards] = useState<BoardSummary[]>(initialBoards);
  const [board, setBoard] = useState<Board | null>(initialBoard);
  const [archived, setArchived] = useState<ArchivedCard[]>(initialArchived);

  const [lang, setLang] = useState<Lang>("en");
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const prefsReady = useRef(false);
  const t: Translate = (key, vars) => translate(lang, key, vars);

  const [error, setError] = useState<string | null>(null);
  const [activeCard, setActiveCard] = useState<Card | null>(null);
  const [dragWidth, setDragWidth] = useState(308);
  const [openCardId, setOpenCardId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);

  const [menuOpen, setMenuOpen] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");

  const [addingList, setAddingList] = useState(false);
  const [listDraft, setListDraft] = useState("");

  const [query, setQuery] = useState("");
  const [labelFilter, setLabelFilter] = useState<string[]>([]);
  const [dueFilter, setDueFilter] = useState<DueFilter>("all");
  const [filterOpen, setFilterOpen] = useState(false);

  const [archiveOpen, setArchiveOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [newCardSignal, setNewCardSignal] = useState(0);

  const [searchResult, setSearchResult] = useState<CardSearchResult | null>(null);

  const searchRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const lastSnapshot = useRef("");

  // Mouse: small movement starts a drag. Touch: long-press starts a drag so a
  // normal swipe still scrolls the board on phones.
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } })
  );

  /* ------------------------------ preferences ---------------------------- */

  useEffect(() => {
    try {
      const savedTheme = localStorage.getItem("mrc-board-theme");
      if (savedTheme === "dark" || savedTheme === "light") setTheme(savedTheme);
      const savedLang = localStorage.getItem("mrc-board-lang");
      if (savedLang === "fa" || savedLang === "en") setLang(savedLang);
    } catch {
      // storage can be unavailable (private mode); defaults are fine
    }
    prefsReady.current = true;
  }, []);

  useEffect(() => {
    if (!prefsReady.current) return;
    document.documentElement.classList.toggle("dark", theme === "dark");
    try {
      localStorage.setItem("mrc-board-theme", theme);
    } catch {
      // ignore
    }
  }, [theme]);

  useEffect(() => {
    if (!prefsReady.current) return;
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "fa" ? "rtl" : "ltr";
    try {
      localStorage.setItem("mrc-board-lang", lang);
    } catch {
      // ignore
    }
  }, [lang]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), toast.timeout ?? 6000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Keep the board fresh when something outside this UI changes the database —
  // e.g. an AI agent using the mrc-board MCP tools while the board is open.
  const currentBoardId = board?.id ?? null;
  useEffect(() => {
    if (!currentBoardId) return;
    if (openCardId || confirm || activeCard || editingTitle || addingList || archiveOpen) return;

    let cancelled = false;

    async function refresh() {
      if (cancelled || document.hidden) return;
      try {
        // Cheap check first: only re-fetch the whole board when it changed.
        const meta = await api<BoardMeta>(`/api/boards/${currentBoardId}/meta`);
        if (cancelled || metaKey(meta) === lastSnapshot.current) return;
        const data = await api<BoardPayload>(
          `/api/boards/${currentBoardId}?cardLimit=${CARD_PAGE_SIZE}`
        );
        if (cancelled) return;
        lastSnapshot.current = boardMetaKey(data.board, data.archived.length);
        setBoard(data.board);
        setBoards(data.boards);
        setArchived(data.archived);
      } catch {
        // transient (e.g. server restarting) — try again on the next tick
      }
    }

    const timer = window.setInterval(() => {
      void refresh();
    }, 4000);
    const onFocus = () => {
      void refresh();
    };
    window.addEventListener("focus", onFocus);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [currentBoardId, openCardId, confirm, activeCard, editingTitle, addingList, archiveOpen]);

  /* ----------------------------- data helpers ---------------------------- */

  async function loadBoard(id: string) {
    const data = await api<BoardPayload>(`/api/boards/${id}?cardLimit=${CARD_PAGE_SIZE}`);
    lastSnapshot.current = boardMetaKey(data.board, data.archived.length);
    setBoard(data.board);
    setBoards(data.boards);
    setArchived(data.archived);
  }

  async function loadOlder(columnId: string) {
    const current = board;
    if (!current) return;
    const column = current.columns.find((c) => c.id === columnId);
    if (!column) return;
    const total = column.total ?? column.cards.length;
    const loaded = column.cards.length;
    if (loaded >= total) return;

    const batch = Math.min(CARD_PAGE_SIZE, total - loaded);
    const offset = total - loaded - batch;
    try {
      setError(null);
      const data = await api<{ cards: Card[]; total: number }>(
        `/api/columns/${columnId}/cards?offset=${offset}&limit=${batch}`
      );
      setBoard((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          columns: prev.columns.map((col) => {
            if (col.id !== columnId) return col;
            const known = new Set(col.cards.map((card) => card.id));
            const older = data.cards.filter((card) => !known.has(card.id));
            return { ...col, cards: [...older, ...col.cards], total: data.total };
          }),
        };
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : t("errorGeneric"));
    }
  }

  function setAutoArchive(days: number) {
    const boardId = board?.id;
    if (!boardId) return;
    setMenuOpen(false);
    void run(async () => {
      await api(`/api/boards/${boardId}`, {
        method: "PATCH",
        body: JSON.stringify({ autoArchiveDays: days > 0 ? days : null }),
      });
      await loadBoard(boardId);
    });
  }

  async function run(task: () => Promise<void>) {
    try {
      setError(null);
      await task();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("errorGeneric"));
      const currentId = board?.id;
      if (currentId) {
        try {
          await loadBoard(currentId);
        } catch {
          // keep the current view; the banner already explains the failure
        }
      }
    }
  }

  function clearFilters() {
    setQuery("");
    setLabelFilter([]);
    setDueFilter("all");
    setFilterOpen(false);
  }

  function resetLocalState() {
    setMenuOpen(false);
    setEditingTitle(false);
    setAddingList(false);
    setListDraft("");
    setOpenCardId(null);
    setActiveCard(null);
    setFilterOpen(false);
    setArchiveOpen(false);
    setSidebarOpen(false);
    clearFilters();
  }

  /* ------------------------------- boards -------------------------------- */

  function selectBoard(id: string) {
    if (id === board?.id) return;
    void run(async () => {
      await loadBoard(id);
      resetLocalState();
    });
  }

  function createNewBoard() {
    void run(async () => {
      const created = await api<Board>("/api/boards", {
        method: "POST",
        body: JSON.stringify({ title: t("newBoardTitle") }),
      });
      resetLocalState();
      await loadBoard(created.id);
    });
  }

  function startTitleEdit() {
    if (!board) return;
    setMenuOpen(false);
    setTitleDraft(board.title);
    setEditingTitle(true);
  }

  function submitTitle(event: FormEvent) {
    event.preventDefault();
    const boardId = board?.id;
    const title = titleDraft.trim();
    setEditingTitle(false);
    if (!boardId || !title) return;
    void run(async () => {
      await api(`/api/boards/${boardId}`, {
        method: "PATCH",
        body: JSON.stringify({ title }),
      });
      await loadBoard(boardId);
    });
  }

  function askDeleteBoard() {
    setMenuOpen(false);
    if (!board) return;
    const target = board;
    setConfirm({
      title: t("deleteBoardTitle"),
      body: t("deleteBoardBody", { title: target.title }),
      confirmLabel: t("deleteBoardConfirm"),
      action: async () => {
        await api(`/api/boards/${target.id}`, { method: "DELETE" });
        setOpenCardId(null);
        const list = await api<BoardSummary[]>("/api/boards");
        setBoards(list);
        setArchived([]);
        if (list.length > 0) {
          await loadBoard(list[0].id);
        } else {
          setBoard(null);
        }
        resetLocalState();
      },
    });
  }

  /* ------------------------------- lists --------------------------------- */

  function submitList(event: FormEvent) {
    event.preventDefault();
    const boardId = board?.id;
    const title = listDraft.trim();
    if (!boardId || !title) return;
    void run(async () => {
      await api("/api/columns", {
        method: "POST",
        body: JSON.stringify({ boardId, title }),
      });
      await loadBoard(boardId);
      setListDraft("");
      setAddingList(false);
    });
  }

  function cancelAddList() {
    setAddingList(false);
    setListDraft("");
  }

  function renameColumn(columnId: string, title: string) {
    const boardId = board?.id;
    if (!boardId) return Promise.resolve();
    return run(async () => {
      await api(`/api/columns/${columnId}`, {
        method: "PATCH",
        body: JSON.stringify({ title }),
      });
      await loadBoard(boardId);
    });
  }

  function askDeleteColumn(column: Column) {
    const boardId = board?.id;
    if (!boardId) return;
    const n = column.total ?? column.cards.length;
    const count = lang === "fa" ? `${n} کارت` : `${n} card${n === 1 ? "" : "s"}`;
    setConfirm({
      title: t("deleteListTitle"),
      body: t("deleteListBody", { title: column.title, count }),
      confirmLabel: t("deleteListConfirm"),
      action: async () => {
        await api(`/api/columns/${column.id}`, { method: "DELETE" });
        await loadBoard(boardId);
      },
    });
  }

  /* -------------------------------- cards -------------------------------- */

  function addCard(columnId: string, title: string) {
    const boardId = board?.id;
    if (!boardId) return Promise.resolve();
    return run(async () => {
      await api("/api/cards", {
        method: "POST",
        body: JSON.stringify({ columnId, title }),
      });
      await loadBoard(boardId);
    });
  }

  async function saveCard(
    cardId: string,
    data: {
      title: string;
      description: string;
      dueDate: string | null;
      priority: Priority | null;
      labelIds: string[];
    }
  ) {
    const boardId = board?.id;
    if (!boardId) return;
    await run(async () => {
      await api(`/api/cards/${cardId}`, {
        method: "PATCH",
        body: JSON.stringify(data),
      });
      setOpenCardId(null);
      await loadBoard(boardId);
    });
  }

  function undoDelete(cardId: string) {
    const boardId = board?.id;
    if (!boardId) return Promise.resolve();
    return run(async () => {
      await api(`/api/cards/${cardId}/trash`, {
        method: "POST",
        body: JSON.stringify({ trashed: false }),
      });
      await loadBoard(boardId);
    });
  }

  async function deleteCard(cardId: string, cardTitle: string) {
    const boardId = board?.id;
    if (!boardId) return;
    await run(async () => {
      await api(`/api/cards/${cardId}/trash`, {
        method: "POST",
        body: JSON.stringify({ trashed: true }),
      });
      setOpenCardId(null);
      await loadBoard(boardId);
      setToast({
        message: t("toastDeleted", { title: cardTitle }),
        actionLabel: t("undo"),
        onAction: () => {
          void undoDelete(cardId);
        },
      });
    });
  }

  function archiveCard(cardId: string) {
    const boardId = board?.id;
    if (!boardId) return Promise.resolve();
    return run(async () => {
      await api(`/api/cards/${cardId}/archive`, {
        method: "POST",
        body: JSON.stringify({ archived: true }),
      });
      setOpenCardId(null);
      await loadBoard(boardId);
    });
  }

  function restoreCard(cardId: string) {
    const boardId = board?.id;
    if (!boardId) return Promise.resolve();
    return run(async () => {
      await api(`/api/cards/${cardId}/archive`, {
        method: "POST",
        body: JSON.stringify({ archived: false }),
      });
      await loadBoard(boardId);
    });
  }

  function askDeleteForever(card: ArchivedCard) {
    const boardId = board?.id;
    if (!boardId) return;
    setConfirm({
      title: t("deleteForeverTitle"),
      body: t("deleteForeverBody", { title: card.title }),
      confirmLabel: t("deleteForeverConfirm"),
      action: async () => {
        await api(`/api/cards/${card.id}`, { method: "DELETE" });
        await loadBoard(boardId);
      },
    });
  }

  /* ------------------------------ card extras ---------------------------- */

  async function createLabel(name: string, color: string): Promise<Label | null> {
    const boardId = board?.id;
    if (!boardId) return null;
    try {
      setError(null);
      const label = await api<Label>("/api/labels", {
        method: "POST",
        body: JSON.stringify({ boardId, name, color }),
      });
      setBoard((prev) => (prev ? { ...prev, labels: [...prev.labels, label] } : prev));
      return label;
    } catch (e) {
      setError(e instanceof Error ? e.message : t("errorGeneric"));
      return null;
    }
  }

  function addChecklistItem(cardId: string, text: string) {
    const boardId = board?.id;
    if (!boardId) return Promise.resolve();
    return run(async () => {
      await api(`/api/cards/${cardId}/checklist`, {
        method: "POST",
        body: JSON.stringify({ text }),
      });
      await loadBoard(boardId);
    });
  }

  function toggleChecklistItem(item: ChecklistItem) {
    const boardId = board?.id;
    if (!boardId) return Promise.resolve();
    return run(async () => {
      await api(`/api/checklist/${item.id}`, {
        method: "PATCH",
        body: JSON.stringify({ done: !item.done }),
      });
      await loadBoard(boardId);
    });
  }

  function deleteChecklistItem(itemId: string) {
    const boardId = board?.id;
    if (!boardId) return Promise.resolve();
    return run(async () => {
      await api(`/api/checklist/${itemId}`, { method: "DELETE" });
      await loadBoard(boardId);
    });
  }

  function addComment(cardId: string, text: string) {
    const boardId = board?.id;
    if (!boardId) return Promise.resolve();
    return run(async () => {
      await api(`/api/cards/${cardId}/comments`, {
        method: "POST",
        body: JSON.stringify({ text }),
      });
      await loadBoard(boardId);
    });
  }

  function deleteComment(commentId: string) {
    const boardId = board?.id;
    if (!boardId) return Promise.resolve();
    return run(async () => {
      await api(`/api/comments/${commentId}`, { method: "DELETE" });
      await loadBoard(boardId);
    });
  }

  function saveTemplate(cardId: string, cardTitle: string) {
    const boardId = board?.id;
    if (!boardId) return Promise.resolve();
    return run(async () => {
      await api("/api/templates", {
        method: "POST",
        body: JSON.stringify({ boardId, cardId }),
      });
      await loadBoard(boardId);
      setToast({ message: t("toastTemplateSaved", { title: cardTitle }), timeout: 3500 });
    });
  }

  function deleteTemplate(templateId: string) {
    const boardId = board?.id;
    if (!boardId) return Promise.resolve();
    return run(async () => {
      await api(`/api/templates/${templateId}`, { method: "DELETE" });
      await loadBoard(boardId);
    });
  }

  function useTemplate(templateId: string, columnId: string) {
    const boardId = board?.id;
    if (!boardId) return Promise.resolve();
    return run(async () => {
      await api(`/api/templates/${templateId}/use`, {
        method: "POST",
        body: JSON.stringify({ columnId }),
      });
      await loadBoard(boardId);
    });
  }

  /* ----------------------------- backup import --------------------------- */

  function exportBackup() {
    setMenuOpen(false);
    void (async () => {
      try {
        const res = await fetch("/api/export");
        if (!res.ok) throw new Error(t("errorGeneric"));
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `mrc-board-backup-${todayISO()}.json`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
      } catch (e) {
        setError(e instanceof Error ? e.message : t("errorGeneric"));
      }
    })();
  }

  function startImport() {
    setMenuOpen(false);
    fileInputRef.current?.click();
  }

  async function handleFilePicked(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    let payload: unknown;
    try {
      payload = JSON.parse(await file.text());
    } catch {
      setError(t("importBadFile"));
      return;
    }
    if (!payload || typeof payload !== "object" || !Array.isArray((payload as { boards?: unknown }).boards)) {
      setError(t("importBadFile"));
      return;
    }

    setConfirm({
      title: t("importConfirmTitle"),
      body: t("importConfirmBody", { name: file.name }),
      confirmLabel: t("importConfirmOk"),
      action: async () => {
        try {
          const data = await api<{ boards: BoardSummary[] }>("/api/import", {
            method: "POST",
            body: JSON.stringify(payload),
          });
          const list = data.boards;
          setBoards(list);
          resetLocalState();
          if (list.length > 0) {
            await loadBoard(list[0].id);
          } else {
            setBoard(null);
            setArchived([]);
          }
        } catch (e) {
          const message = e instanceof Error ? e.message : "";
          throw new Error(message === "invalid_backup" ? t("importBadFile") : message || t("errorGeneric"));
        }
      },
    });
  }

  /* ----------------------------- drag & drop ----------------------------- */

  function findCard(cardId: string): Card | undefined {
    return board?.columns.flatMap((column) => column.cards).find((card) => card.id === cardId);
  }

  function handleDragStart(event: DragStartEvent) {
    if (filtering) return;
    setMenuOpen(false);
    setActiveCard(findCard(String(event.active.id)) ?? null);
    const width = event.active.rect.current.initial?.width;
    if (width) setDragWidth(width);
  }

  function handleDragEnd(event: DragEndEvent) {
    setActiveCard(null);
    const current = board;
    if (!current || filtering) return;

    const { active, over } = event;
    if (!over) return;

    const activeId = String(active.id);
    const overId = String(over.id);
    if (activeId === overId) return;

    const fromCol = current.columns.find((col) => col.cards.some((card) => card.id === activeId));
    if (!fromCol) return;
    const moving = fromCol.cards.find((card) => card.id === activeId);
    if (!moving) return;

    let toCol: Column;
    let toIndex: number;
    const overCol = current.columns.find((col) => col.cards.some((card) => card.id === overId));

    if (overCol) {
      toCol = overCol;
      toIndex = overCol.cards.findIndex((card) => card.id === overId);
    } else {
      const overList = current.columns.find((col) => col.id === overId);
      if (!overList) return;
      toCol = overList;
      toIndex = overList.cards.length;
    }

    let nextCards: Card[];
    if (fromCol.id === toCol.id) {
      const oldIndex = fromCol.cards.findIndex((card) => card.id === activeId);
      if (oldIndex === toIndex) return;
      nextCards = arrayMove(fromCol.cards, oldIndex, toIndex);
    } else {
      nextCards = [...toCol.cards];
      nextCards.splice(toIndex, 0, { ...moving, columnId: toCol.id });
    }

    const columns = current.columns.map((col) => {
      if (col.id === fromCol.id && col.id === toCol.id) return { ...col, cards: nextCards };
      if (col.id === fromCol.id) {
        return { ...col, cards: col.cards.filter((card) => card.id !== activeId) };
      }
      if (col.id === toCol.id) return { ...col, cards: nextCards };
      return col;
    });

    // Optimistic update, then persist. Only the newest page of each column is
    // loaded in the client, so we send neighbour anchors instead of the full
    // order; the server places the card relative to them in the real list.
    setBoard({ ...current, columns });
    const targetColumnId = toCol.id;
    const movedIndex = nextCards.findIndex((card) => card.id === activeId);
    const aboveCardId = movedIndex > 0 ? nextCards[movedIndex - 1].id : null;
    const belowCardId =
      movedIndex >= 0 && movedIndex < nextCards.length - 1 ? nextCards[movedIndex + 1].id : null;

    void (async () => {
      try {
        await api("/api/cards/move", {
          method: "POST",
          body: JSON.stringify({ cardId: activeId, toColumnId: targetColumnId, aboveCardId, belowCardId }),
        });
      } catch (e) {
        setError(e instanceof Error ? e.message : t("errorGeneric"));
        try {
          await loadBoard(current.id);
        } catch {
          // banner already shows the failure
        }
      }
    })();
  }

  /* ------------------------------- derived ------------------------------- */

  const totalCards = board
    ? (board.totalCards ??
      board.columns.reduce((n, col) => n + (col.total ?? col.cards.length), 0))
    : 0;
  const normalizedQuery = query.trim().toLowerCase();
  const activeFilterCount = labelFilter.length + (dueFilter !== "all" ? 1 : 0);
  const filtering = normalizedQuery.length > 0 || activeFilterCount > 0;

  const matchedCards = searchResult?.cards ?? [];
  const visibleColumns = board
    ? board.columns.map((column) => {
        const cards = filtering
          ? matchedCards.filter((card) => card.columnId === column.id)
          : column.cards;
        return {
          column,
          cards,
          total: filtering ? cards.length : (column.total ?? column.cards.length),
        };
      })
    : [];
  const visibleTotal = filtering ? (searchResult?.total ?? 0) : totalCards;

  const openCard = openCardId
    ? (board?.columns.flatMap((column) => column.cards).find((card) => card.id === openCardId) ??
      matchedCards.find((card) => card.id === openCardId))
    : undefined;
  const openCardColumn = openCard
    ? board?.columns.find((column) => column.id === openCard.columnId)
    : undefined;

  function handleConfirm() {
    if (!confirm) return;
    const action = confirm.action;
    setConfirm(null);
    void run(action);
  }

  function toggleLabelFilter(id: string) {
    setLabelFilter((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  const dueFilterLabel = (value: DueFilter) => {
    switch (value) {
      case "overdue":
        return t("filterOverdue");
      case "today":
        return t("filterToday");
      case "upcoming":
        return t("filterUpcoming");
      case "none":
        return t("filterNone");
      default:
        return t("filterAll");
    }
  };

  const cardCountText =
    lang === "fa"
      ? t("cardCountMany", { n: totalCards })
      : totalCards === 1
        ? t("cardCountOne", { n: totalCards })
        : t("cardCountMany", { n: totalCards });
  const listCountValue = board?.columns.length ?? 0;
  const listCountText =
    lang === "fa"
      ? t("listCountMany", { n: listCountValue })
      : listCountValue === 1
        ? t("listCountOne", { n: listCountValue })
        : t("listCountMany", { n: listCountValue });

  // Search/filter runs on the server so it also finds cards beyond the loaded
  // window (e.g. old Done cards that are not in the last page).
  useEffect(() => {
    if (!board || !filtering) {
      setSearchResult(null);
      return;
    }
    const boardId = board.id;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams();
        if (normalizedQuery) params.set("q", normalizedQuery);
        if (labelFilter.length > 0) params.set("labels", labelFilter.join(","));
        if (dueFilter !== "all") params.set("due", dueFilter);
        params.set("today", todayISO());
        const data = await api<CardSearchResult>(
          `/api/boards/${boardId}/search?${params.toString()}`
        );
        if (!cancelled) setSearchResult(data);
      } catch {
        if (!cancelled) setSearchResult({ cards: [], total: 0 });
      }
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [board?.id, board?.updatedAt, filtering, normalizedQuery, labelFilter, dueFilter]);

  // Keyboard shortcuts: "/" search, "n" new card in the first list, Esc closes popovers.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        if (filterOpen) setFilterOpen(false);
        if (sidebarOpen) setSidebarOpen(false);
        return;
      }
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (openCardId || confirm || archiveOpen || filterOpen || sidebarOpen) return;

      if (event.key === "/") {
        event.preventDefault();
        searchRef.current?.focus();
      } else if (event.key === "n" || event.key === "N") {
        if (!board || board.columns.length === 0) return;
        event.preventDefault();
        setNewCardSignal((value) => value + 1);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [openCardId, confirm, archiveOpen, filterOpen, sidebarOpen, board]);

  /* -------------------------------- render ------------------------------- */

  const i18n = { lang, dir: (lang === "fa" ? "rtl" : "ltr") as "ltr" | "rtl", t };

  return (
    <I18nProvider value={i18n}>
      <DndContext
        id="mrc-board"
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        onDragCancel={() => setActiveCard(null)}
      >
        <div className="flex h-dvh overflow-hidden bg-[linear-gradient(180deg,var(--app-from),var(--app-to))] text-plum">
          <div className="hidden h-full shrink-0 lg:block">
            <Sidebar
              boards={boards}
              board={board}
              onSelectBoard={selectBoard}
              onNewBoard={createNewBoard}
            />
          </div>

          {sidebarOpen && (
            <div
              className="fixed inset-0 z-40 lg:hidden"
              role="dialog"
              aria-modal="true"
              aria-label={t("openMenu")}
            >
              <div
                className="absolute inset-0 bg-[#3D1B2E]/55"
                onClick={() => setSidebarOpen(false)}
              />
              <div className="absolute inset-y-0 start-0 w-[264px] max-w-[84vw] shadow-[var(--shadow-pop)]">
                <Sidebar
                  boards={boards}
                  board={board}
                  onSelectBoard={(id) => {
                    setSidebarOpen(false);
                    selectBoard(id);
                  }}
                  onNewBoard={() => {
                    setSidebarOpen(false);
                    createNewBoard();
                  }}
                />
              </div>
            </div>
          )}

          <main className="flex min-w-0 flex-1 flex-col gap-3 overflow-y-auto px-4 pb-6 pt-4 sm:gap-[14px] sm:px-6 sm:pt-5 lg:px-[34px] lg:pb-[22px] lg:pt-[26px]">
            {error && (
              <div className="flex items-center justify-between gap-3 rounded-2xl bg-surface px-4 py-3 text-sm font-bold text-danger shadow-[var(--shadow-card)]">
                <span className="min-w-0 break-words">{error}</span>
                <button type="button" onClick={() => setError(null)} className="text-plum-mute">
                  ✕
                </button>
              </div>
            )}

            {!board ? (
              <NoBoard onCreate={createNewBoard} />
            ) : (
              <>
                <header className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between lg:gap-4">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <button
                      type="button"
                      onClick={() => setSidebarOpen(true)}
                      aria-label={t("openMenu")}
                      className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface text-lg font-extrabold text-plum shadow-[var(--shadow-soft)] transition hover:bg-tint lg:hidden"
                    >
                      ☰
                    </button>
                    <div className="min-w-0">
                    {editingTitle ? (
                      <form onSubmit={submitTitle}>
                        <input
                          autoFocus
                          dir="auto"
                          value={titleDraft}
                          onChange={(event) => setTitleDraft(event.target.value)}
                          onFocus={(event) => event.currentTarget.select()}
                          onBlur={() => setEditingTitle(false)}
                          onKeyDown={(event) => {
                            if (event.key === "Escape") setEditingTitle(false);
                          }}
                          aria-label={t("boardTitleAria")}
                          className="w-full max-w-[520px] rounded-2xl bg-[var(--glass-strong)] px-3 py-1 font-display text-[26px] font-semibold leading-tight text-plum outline-none ring-2 ring-bubble sm:text-[30px] lg:text-[34px]"
                        />
                      </form>
                    ) : (
                      <h1
                        dir="auto"
                        className="truncate font-display text-[26px] font-semibold leading-tight text-plum sm:text-[30px] lg:text-[34px]"
                      >
                        {board.title}
                      </h1>
                    )}
                    <p className="mt-0.5 text-[12.5px] font-semibold text-ink-subtitle sm:text-[13.5px]">
                      {cardCountText} · {listCountText} · {t("savedLocally")}
                    </p>
                    </div>
                  </div>

                  <div className="relative flex flex-wrap items-center gap-2 lg:gap-2.5">
                    <button
                      type="button"
                      onClick={() => setLang((value) => (value === "en" ? "fa" : "en"))}
                      aria-label={t("langToggleAria")}
                      title={t("langToggleAria")}
                      className="flex h-10 min-w-10 items-center justify-center rounded-full bg-surface px-3 text-[13px] font-extrabold text-plum shadow-[var(--shadow-soft)] transition hover:bg-tint lg:h-11 lg:min-w-11"
                    >
                      {t("langToggle")}
                    </button>

                    <button
                      type="button"
                      onClick={() => setTheme((value) => (value === "dark" ? "light" : "dark"))}
                      aria-label={theme === "dark" ? t("switchToLight") : t("switchToDark")}
                      title={theme === "dark" ? t("switchToLight") : t("switchToDark")}
                      className="flex h-10 w-10 items-center justify-center rounded-full bg-surface text-xl font-extrabold text-plum shadow-[var(--shadow-soft)] transition hover:bg-tint lg:h-11 lg:w-11"
                    >
                      {theme === "dark" ? "☀" : "☾"}
                    </button>

                    <button
                      type="button"
                      onClick={() => setMenuOpen((v) => !v)}
                      aria-label={t("boardMenu")}
                      className="flex h-10 w-10 items-center justify-center rounded-full bg-surface text-xl font-extrabold text-plum shadow-[var(--shadow-soft)] transition hover:bg-tint lg:h-11 lg:w-11"
                    >
                      ⋯
                    </button>

                    {menuOpen && (
                      <>
                        <div className="fixed inset-0 z-10" onClick={() => setMenuOpen(false)} />
                        <div className="absolute end-0 top-14 z-20 w-60 rounded-2xl bg-surface p-1.5 shadow-[var(--shadow-pop)] ring-1 ring-black/5">
                          <button
                            type="button"
                            onClick={startTitleEdit}
                            className="block w-full rounded-xl px-3 py-2 text-start text-sm font-bold text-plum hover:bg-tint"
                          >
                            {t("renameBoard")}
                          </button>
                          <button
                            type="button"
                            onClick={exportBackup}
                            className="block w-full rounded-xl px-3 py-2 text-start text-sm font-bold text-plum hover:bg-tint"
                          >
                            {t("exportJson")}
                          </button>
                          <button
                            type="button"
                            onClick={startImport}
                            className="block w-full rounded-xl px-3 py-2 text-start text-sm font-bold text-plum hover:bg-tint"
                          >
                            {t("importJson")}
                          </button>
                          <div className="my-1 h-px bg-line" />
                          <div className="px-3 py-2">
                            <label className="block text-[11px] font-extrabold tracking-[0.12em] text-plum-mute">
                              {t("autoArchive")}
                            </label>
                            <select
                              value={board.autoArchiveDays ?? 0}
                              onChange={(event) => setAutoArchive(Number(event.target.value))}
                              className="mt-1.5 w-full rounded-xl border-[1.5px] border-line-strong bg-soft px-2.5 py-1.5 text-[13px] font-bold text-plum outline-none focus:border-bubble"
                            >
                              <option value={0}>{t("autoArchiveOff")}</option>
                              {AUTO_ARCHIVE_OPTIONS.map((days) => (
                                <option key={days} value={days}>
                                  {t("autoArchiveDaysOption", { n: days })}
                                </option>
                              ))}
                            </select>
                            <p className="mt-1.5 text-[11px] font-semibold leading-relaxed text-plum-mute">
                              {t("autoArchiveHint")}
                            </p>
                          </div>
                          <div className="my-1 h-px bg-line" />
                          <button
                            type="button"
                            onClick={askDeleteBoard}
                            className="block w-full rounded-xl px-3 py-2 text-start text-sm font-bold text-danger hover:bg-tint"
                          >
                            {t("deleteBoard")}
                          </button>
                          <div className="my-1 h-px bg-line" />
                          <p className="px-3 py-1.5 text-[11px] font-semibold leading-relaxed text-plum-mute">
                            {t("shortcutsHint")}
                          </p>
                        </div>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => setAddingList(true)}
                      className="flex h-10 items-center gap-2 rounded-[14px] bg-[linear-gradient(90deg,#FF5B9D,#FF3D8B)] px-4 font-display text-[15px] font-semibold text-white shadow-[0_8px_16px_rgba(255,61,139,0.3)] transition hover:brightness-105 sm:h-[46px] sm:px-5 sm:text-base"
                    >
                      {t("addList")}
                    </button>
                  </div>
                </header>

                {/* Toolbar: search, filters, archive */}
                <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3">
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 sm:gap-2.5">
                    <div className="flex h-11 w-full items-center gap-2 rounded-[14px] bg-surface px-3.5 shadow-[var(--shadow-soft)] ring-1 ring-transparent transition focus-within:ring-[#FF8FBE] sm:w-[300px]">
                      <span className="text-sm">🔍</span>
                      <input
                        ref={searchRef}
                        dir="auto"
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Escape") {
                            setQuery("");
                            event.currentTarget.blur();
                          }
                        }}
                        placeholder={t("searchPlaceholder")}
                        aria-label={t("searchAria")}
                        className="min-w-0 flex-1 bg-transparent text-[15px] font-bold text-plum outline-none placeholder:font-semibold placeholder:text-placeholder"
                      />
                      {query ? (
                        <button
                          type="button"
                          onClick={() => setQuery("")}
                          aria-label={t("clearSearch")}
                          className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full bg-track-soft text-xs font-extrabold text-plum-soft"
                        >
                          ×
                        </button>
                      ) : (
                        <span className="shrink-0 rounded-lg bg-chip px-2 py-0.5 text-xs font-extrabold text-plum-mute">
                          /
                        </span>
                      )}
                    </div>

                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setFilterOpen((v) => !v)}
                        aria-expanded={filterOpen}
                        className={`flex h-11 items-center gap-2 rounded-[14px] bg-surface px-4 text-[14px] font-extrabold text-plum shadow-[var(--shadow-soft)] transition ${
                          activeFilterCount > 0 ? "ring-[1.5px] ring-[#FF8FBE]" : "ring-1 ring-transparent"
                        }`}
                      >
                        <span>⚙</span> {t("filters")}
                        {activeFilterCount > 0 && (
                          <span className="rounded-full bg-bubble px-1.5 py-0.5 text-[11px] font-extrabold leading-none text-white">
                            {activeFilterCount}
                          </span>
                        )}
                      </button>

                      {filterOpen && (
                        <>
                          <div className="fixed inset-0 z-20" onClick={() => setFilterOpen(false)} />
                          <div className="absolute start-0 top-[52px] z-30 w-[300px] rounded-2xl bg-surface p-4 shadow-[var(--shadow-pop)] ring-1 ring-black/5">
                            <p className="text-[11px] font-extrabold tracking-[0.12em] text-plum-mute">
                              {t("labels")}
                            </p>
                            <div className="mt-1.5 flex flex-col gap-0.5">
                              {board.labels.length === 0 && (
                                <p className="px-1 py-1 text-xs font-semibold text-ink-mute">
                                  {t("noLabelsYet")}
                                </p>
                              )}
                              {board.labels.map((label) => {
                                const active = labelFilter.includes(label.id);
                                const c = labelColor(label.color);
                                return (
                                  <button
                                    key={label.id}
                                    type="button"
                                    onClick={() => toggleLabelFilter(label.id)}
                                    className={`flex items-center gap-2 rounded-[10px] px-2 py-1.5 text-start text-[13px] font-extrabold transition hover:bg-tint ${
                                      active ? "bg-tint" : ""
                                    }`}
                                  >
                                    <span className="h-2.5 w-2.5 rounded-full" style={{ background: c.dot }} />
                                    <span dir="auto" className="flex-1 truncate text-plum">
                                      {label.name}
                                    </span>
                                    {active && <span style={{ color: c.color }}>✓</span>}
                                  </button>
                                );
                              })}
                            </div>

                            <p className="mt-3 text-[11px] font-extrabold tracking-[0.12em] text-plum-mute">
                              {t("dueDate")}
                            </p>
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              {DUE_FILTERS.map((option) => (
                                <button
                                  key={option}
                                  type="button"
                                  onClick={() => setDueFilter(option)}
                                  className={`rounded-full px-2.5 py-1 text-xs font-extrabold transition ${
                                    dueFilter === option
                                      ? "bg-bubble text-white"
                                      : "bg-tint text-pink-ink hover:brightness-95"
                                  }`}
                                >
                                  {dueFilterLabel(option)}
                                </button>
                              ))}
                            </div>

                            <div className="mt-3 flex justify-end">
                              <button
                                type="button"
                                onClick={clearFilters}
                                className="text-xs font-extrabold text-pink-ink underline"
                              >
                                {t("clearFilters")}
                              </button>
                            </div>
                          </div>
                        </>
                      )}
                    </div>

                    {labelFilter.map((id) => {
                      const label = board.labels.find((l) => l.id === id);
                      if (!label) return null;
                      const c = labelColor(label.color);
                      return (
                        <span
                          key={id}
                          className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[12.5px] font-extrabold"
                          style={{ background: c.bg, color: c.color }}
                        >
                          🏷️ <bdi>{label.name}</bdi>
                          <button
                            type="button"
                            onClick={() => toggleLabelFilter(id)}
                            aria-label={t("removeFilterLabel", { name: label.name })}
                            className="leading-none"
                          >
                            ×
                          </button>
                        </span>
                      );
                    })}

                    {dueFilter !== "all" && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-pink-chip px-3 py-1.5 text-[12.5px] font-extrabold text-pink-chip-ink">
                        📅 {dueFilterLabel(dueFilter)}
                        <button
                          type="button"
                          onClick={() => setDueFilter("all")}
                          aria-label={t("removeDueFilter")}
                          className="leading-none"
                        >
                          ×
                        </button>
                      </span>
                    )}

                    {filtering && (
                      <button
                        type="button"
                        onClick={clearFilters}
                        className="text-[13px] font-extrabold text-pink-ink underline"
                      >
                        {t("clearAll")}
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-3">
                    {filtering && (
                      <span className="text-[13px] font-extrabold text-ink-subtitle">
                        {t("showingCount", { visible: visibleTotal, total: totalCards })}
                      </span>
                    )}
                    {filtering && searchResult && searchResult.total > searchResult.cards.length && (
                      <span className="text-[12px] font-semibold text-ink-mute">
                        {t("searchLimitHint", { n: searchResult.cards.length })}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => setArchiveOpen(true)}
                      aria-label={t("openArchive")}
                      className="flex h-10 items-center gap-2 rounded-xl bg-[var(--glass)] px-3.5 text-[14px] font-extrabold text-plum transition hover:bg-[var(--glass-strong)]"
                    >
                      <span>🗄️</span> {t("archive")}
                      <span className="rounded-full bg-pink-chip px-2 py-0.5 text-xs font-extrabold text-pink-chip-ink">
                        {archived.length}
                      </span>
                    </button>
                  </div>
                </div>

                {board.columns.length === 0 ? (
                  <EmptyBoard
                    adding={addingList}
                    draft={listDraft}
                    onDraft={setListDraft}
                    onSubmit={submitList}
                    onStart={() => setAddingList(true)}
                    onCancel={cancelAddList}
                  />
                ) : (
                  <>
                    <div className="-mx-4 flex snap-x snap-mandatory items-start gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:gap-[22px] sm:px-0 lg:snap-none">
                      {visibleColumns.map(({ column, cards, total }, index) => (
                        <ListColumn
                          key={column.id}
                          column={column}
                          index={index}
                          cards={cards}
                          total={total}
                          filtering={filtering}
                          templates={board.templates}
                          autoAddSignal={index === 0 ? newCardSignal : 0}
                          onAddCard={addCard}
                          onLoadOlder={loadOlder}
                          onRenameColumn={renameColumn}
                          onDeleteColumn={askDeleteColumn}
                          onOpenCard={(card) => setOpenCardId(card.id)}
                          onUseTemplate={useTemplate}
                          onDeleteTemplate={deleteTemplate}
                        />
                      ))}
                    </div>

                    <div>
                      {addingList ? (
                        <ListComposer
                          draft={listDraft}
                          onDraft={setListDraft}
                          onSubmit={submitList}
                          onCancel={cancelAddList}
                          submitLabel={t("addList")}
                          placeholder={t("composerListPlaceholder")}
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={() => setAddingList(true)}
                          className="w-full rounded-[14px] border-2 border-dashed border-[#FF7FB5] bg-[var(--glass)] px-4 py-3 text-center font-display text-base font-medium text-bubble-deep transition hover:bg-[var(--glass-strong)] sm:w-auto"
                        >
                          {t("addAnotherList")}
                        </button>
                      )}
                    </div>
                  </>
                )}
              </>
            )}
          </main>
        </div>

        {openCard && openCardColumn && board && (
          <CardModal
            key={openCard.id}
            card={openCard}
            columnTitle={openCardColumn.title}
            boardLabels={board.labels}
            onClose={() => setOpenCardId(null)}
            onSave={(data) => saveCard(openCard.id, data)}
            onDelete={() => deleteCard(openCard.id, openCard.title)}
            onArchive={() => archiveCard(openCard.id)}
            onCreateTemplate={() => saveTemplate(openCard.id, openCard.title)}
            onCreateLabel={createLabel}
            onAddChecklistItem={(text) => addChecklistItem(openCard.id, text)}
            onToggleChecklistItem={(item) => toggleChecklistItem(item)}
            onDeleteChecklistItem={(itemId) => deleteChecklistItem(itemId)}
            onAddComment={(text) => addComment(openCard.id, text)}
            onDeleteComment={(commentId) => deleteComment(commentId)}
          />
        )}

        {archiveOpen && board && (
          <ArchiveDrawer
            archived={archived}
            onClose={() => setArchiveOpen(false)}
            onRestore={(card) => void restoreCard(card.id)}
            onDeleteForever={askDeleteForever}
          />
        )}

        {confirm && (
          <ConfirmDialog
            title={confirm.title}
            body={confirm.body}
            confirmLabel={confirm.confirmLabel}
            onCancel={() => setConfirm(null)}
            onConfirm={handleConfirm}
          />
        )}

        {toast && (
          <div
            role="status"
            className="fixed bottom-6 left-1/2 z-[65] flex max-w-[calc(100vw-32px)] -translate-x-1/2 items-center gap-2 rounded-2xl bg-[#2B1B2F] py-2.5 pe-2.5 ps-4 text-sm font-bold text-white shadow-[0_14px_30px_rgba(61,27,46,0.4)]"
          >
            <span dir="auto" className="max-w-[320px] truncate">
              {toast.message}
            </span>
            {toast.actionLabel && (
              <button
                type="button"
                onClick={() => {
                  const action = toast.onAction;
                  setToast(null);
                  action?.();
                }}
                className="shrink-0 rounded-lg bg-white/15 px-3 py-1.5 font-display text-sm font-semibold text-[#FF9FC8] transition hover:bg-white/25"
              >
                {toast.actionLabel}
              </button>
            )}
          </div>
        )}

        <input
          ref={fileInputRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={handleFilePicked}
        />

        <DragOverlay>
          {activeCard ? (
            <div
              style={{ width: dragWidth }}
              className="rotate-2 rounded-[18px] bg-card p-4 shadow-[0_18px_30px_rgba(0,0,0,0.25)] ring-2 ring-bubble"
            >
              <CardContent card={activeCard} />
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
    </I18nProvider>
  );
}
