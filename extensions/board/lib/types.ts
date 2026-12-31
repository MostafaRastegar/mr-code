export type Lang = "en" | "fa";

export type Priority = "low" | "medium" | "high";

export type Label = {
  id: string;
  boardId: string;
  name: string;
  color: string;
};

export type ChecklistItem = {
  id: string;
  cardId: string;
  text: string;
  done: boolean;
  position: number;
};

export type Comment = {
  id: string;
  cardId: string;
  text: string;
  createdAt: number;
};

export type Card = {
  id: string;
  columnId: string;
  title: string;
  description: string;
  position: number;
  createdAt: number;
  updatedAt: number;
  dueDate: string | null; // YYYY-MM-DD
  priority: Priority | null;
  archived: boolean;
  archivedAt: number | null;
  deletedAt: number | null;
  labels: Label[];
  checklist: ChecklistItem[];
  comments: Comment[];
};

export type ArchivedCard = Card & {
  columnTitle: string;
};

export type CardTemplate = {
  id: string;
  boardId: string;
  title: string;
  description: string;
  checklist: string[];
  createdAt: number;
};

export type Column = {
  id: string;
  boardId: string;
  title: string;
  position: number;
  createdAt: number;
  updatedAt: number;
  cards: Card[];
};

export type Board = {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  labels: Label[];
  templates: CardTemplate[];
  columns: Column[];
};

export type BoardSummary = {
  id: string;
  title: string;
  cardCount: number;
};

export type BoardPayload = {
  board: Board;
  boards: BoardSummary[];
  archived: ArchivedCard[];
};
