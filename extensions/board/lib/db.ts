import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type {
  ArchivedCard,
  Board,
  BoardSummary,
  Card,
  CardTemplate,
  ChecklistItem,
  Column,
  Comment,
  Label,
  Priority,
} from "./types";

type Row = Record<string, unknown>;

type GlobalWithDb = typeof globalThis & { __mrcBoardDb?: DatabaseSync };

const STARTER_LABELS: [name: string, color: string][] = [
  ["Design", "pink"],
  ["Brand", "purple"],
  ["Marketing", "yellow"],
  ["Ops", "mint"],
];

const PRIORITY_VALUES: Priority[] = ["low", "medium", "high"];

/* ------------------------------- opening ------------------------------- */

function openDb(): DatabaseSync {
  // The board lives inside the project: <workspace>/.opencode/mrc-board/board.db
  // MRC_BOARD_DB_PATH overrides it (the VS Code extension passes its workspace path).
  const file = process.env.MRC_BOARD_DB_PATH
    ? path.resolve(process.env.MRC_BOARD_DB_PATH)
    : path.join(process.cwd(), ".opencode", "mrc-board", "board.db");
  fs.mkdirSync(path.dirname(file), { recursive: true });

  const db = new DatabaseSync(file);
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec(`
    CREATE TABLE IF NOT EXISTS boards (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS "columns" (
      id TEXT PRIMARY KEY,
      board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      position REAL NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS cards (
      id TEXT PRIMARY KEY,
      column_id TEXT NOT NULL REFERENCES "columns"(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      position REAL NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS labels (
      id TEXT PRIMARY KEY,
      board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      color TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS card_labels (
      card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
      label_id TEXT NOT NULL REFERENCES labels(id) ON DELETE CASCADE,
      PRIMARY KEY (card_id, label_id)
    );

    CREATE TABLE IF NOT EXISTS checklist_items (
      id TEXT PRIMARY KEY,
      card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
      text TEXT NOT NULL,
      done INTEGER NOT NULL DEFAULT 0,
      position REAL NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS comments (
      id TEXT PRIMARY KEY,
      card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
      text TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS card_templates (
      id TEXT PRIMARY KEY,
      board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      checklist_json TEXT NOT NULL DEFAULT '[]',
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_columns_board ON "columns"(board_id);
    CREATE INDEX IF NOT EXISTS idx_cards_column ON cards(column_id);
    CREATE INDEX IF NOT EXISTS idx_labels_board ON labels(board_id);
    CREATE INDEX IF NOT EXISTS idx_checklist_card ON checklist_items(card_id);
    CREATE INDEX IF NOT EXISTS idx_comments_card ON comments(card_id);
    CREATE INDEX IF NOT EXISTS idx_templates_board ON card_templates(board_id);
  `);

  migrate(db);
  return db;
}

function hasColumn(db: DatabaseSync, table: string, column: string): boolean {
  const rows = db.prepare(`PRAGMA table_info("${table}")`).all() as Row[];
  return rows.some((r) => String(r.name) === column);
}

function addColumnIfMissing(db: DatabaseSync, table: string, column: string, ddl: string) {
  if (!hasColumn(db, table, column)) {
    db.exec(`ALTER TABLE "${table}" ADD COLUMN ${ddl}`);
  }
}

function migrate(db: DatabaseSync) {
  // Phase 2: due dates + archive. Phase 3: priority + soft delete (undo).
  addColumnIfMissing(db, "cards", "due_date", "due_date TEXT");
  addColumnIfMissing(db, "cards", "archived", "archived INTEGER NOT NULL DEFAULT 0");
  addColumnIfMissing(db, "cards", "archived_at", "archived_at INTEGER");
  addColumnIfMissing(db, "cards", "priority", "priority TEXT");
  addColumnIfMissing(db, "cards", "deleted_at", "deleted_at INTEGER");

  // Give boards that existed before labels a starter set, once.
  const flag = db.prepare("SELECT value FROM meta WHERE key = 'starter_labels_v1'").get() as
    | Row
    | undefined;
  if (flag) return;

  const boards = db.prepare("SELECT id FROM boards").all() as Row[];
  for (const b of boards) {
    const count = db.prepare("SELECT COUNT(*) AS n FROM labels WHERE board_id = ?").get(String(b.id)) as Row;
    if (Number(count.n) === 0) seedStarterLabels(db, String(b.id));
  }
  db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('starter_labels_v1', '1')").run();
}

export function getDb(): DatabaseSync {
  const g = globalThis as GlobalWithDb;
  if (!g.__mrcBoardDb) {
    g.__mrcBoardDb = openDb();
    seedIfEmpty(g.__mrcBoardDb);
  }
  return g.__mrcBoardDb;
}

/* ------------------------------- mappers ------------------------------- */

function toPriority(value: unknown): Priority | null {
  return typeof value === "string" && (PRIORITY_VALUES as string[]).includes(value)
    ? (value as Priority)
    : null;
}

function mapCard(r: Row): Card {
  return {
    id: String(r.id),
    columnId: String(r.column_id),
    title: String(r.title),
    description: String(r.description ?? ""),
    position: Number(r.position),
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
    dueDate: r.due_date ? String(r.due_date) : null,
    priority: toPriority(r.priority),
    archived: Number(r.archived ?? 0) === 1,
    archivedAt: r.archived_at != null ? Number(r.archived_at) : null,
    deletedAt: r.deleted_at != null ? Number(r.deleted_at) : null,
    labels: [],
    checklist: [],
    comments: [],
  };
}

function mapLabel(r: Row): Label {
  return {
    id: String(r.id),
    boardId: String(r.board_id),
    name: String(r.name),
    color: String(r.color),
  };
}

function parseStringArray(json: unknown): string[] {
  if (typeof json !== "string") return [];
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

function mapTemplate(r: Row): CardTemplate {
  return {
    id: String(r.id),
    boardId: String(r.board_id),
    title: String(r.title),
    description: String(r.description ?? ""),
    checklist: parseStringArray(r.checklist_json),
    createdAt: Number(r.created_at),
  };
}

function attachCardDetails(db: DatabaseSync, cards: Card[]) {
  if (cards.length === 0) return;
  const ids = cards.map((c) => c.id);
  const marks = ids.map(() => "?").join(",");

  const labelRows = db
    .prepare(
      `SELECT cl.card_id, l.* FROM card_labels cl
       JOIN labels l ON l.id = cl.label_id
       WHERE cl.card_id IN (${marks})
       ORDER BY l.created_at ASC, l.name ASC`
    )
    .all(...ids) as Row[];
  const labelsByCard = new Map<string, Label[]>();
  for (const r of labelRows) {
    const cardId = String(r.card_id);
    const list = labelsByCard.get(cardId) ?? [];
    list.push(mapLabel(r));
    labelsByCard.set(cardId, list);
  }

  const itemRows = db
    .prepare(
      `SELECT * FROM checklist_items WHERE card_id IN (${marks}) ORDER BY position ASC, created_at ASC`
    )
    .all(...ids) as Row[];
  const itemsByCard = new Map<string, ChecklistItem[]>();
  for (const r of itemRows) {
    const cardId = String(r.card_id);
    const list = itemsByCard.get(cardId) ?? [];
    list.push({
      id: String(r.id),
      cardId,
      text: String(r.text),
      done: Number(r.done) === 1,
      position: Number(r.position),
    });
    itemsByCard.set(cardId, list);
  }

  const commentRows = db
    .prepare(`SELECT * FROM comments WHERE card_id IN (${marks}) ORDER BY created_at ASC`)
    .all(...ids) as Row[];
  const commentsByCard = new Map<string, Comment[]>();
  for (const r of commentRows) {
    const cardId = String(r.card_id);
    const list = commentsByCard.get(cardId) ?? [];
    list.push({ id: String(r.id), cardId, text: String(r.text), createdAt: Number(r.created_at) });
    commentsByCard.set(cardId, list);
  }

  for (const card of cards) {
    card.labels = labelsByCard.get(card.id) ?? [];
    card.checklist = itemsByCard.get(card.id) ?? [];
    card.comments = commentsByCard.get(card.id) ?? [];
  }
}

function touchBoard(db: DatabaseSync, boardId: string, now = Date.now()) {
  db.prepare("UPDATE boards SET updated_at = ? WHERE id = ?").run(now, boardId);
}

function boardIdOfColumn(db: DatabaseSync, columnId: string): string | null {
  const row = db.prepare(`SELECT board_id FROM "columns" WHERE id = ?`).get(columnId) as
    | Row
    | undefined;
  return row ? String(row.board_id) : null;
}

/* ------------------------------- boards -------------------------------- */

export function listBoards(): BoardSummary[] {
  const rows = getDb()
    .prepare(
      `SELECT b.id, b.title, COUNT(c.id) AS card_count
       FROM boards b
       LEFT JOIN "columns" col ON col.board_id = b.id
       LEFT JOIN cards c ON c.column_id = col.id AND c.archived = 0 AND c.deleted_at IS NULL
       GROUP BY b.id
       ORDER BY b.updated_at DESC`
    )
    .all() as Row[];

  return rows.map((r) => ({
    id: String(r.id),
    title: String(r.title),
    cardCount: Number(r.card_count),
  }));
}

function getBoardLabels(db: DatabaseSync, boardId: string): Label[] {
  return (
    db.prepare("SELECT * FROM labels WHERE board_id = ? ORDER BY created_at ASC, name ASC").all(boardId) as Row[]
  ).map(mapLabel);
}

function getBoardTemplates(db: DatabaseSync, boardId: string): CardTemplate[] {
  return (
    db
      .prepare("SELECT * FROM card_templates WHERE board_id = ? ORDER BY created_at ASC, title ASC")
      .all(boardId) as Row[]
  ).map(mapTemplate);
}

export function getBoard(id: string): Board | null {
  const db = getDb();
  const board = db.prepare("SELECT * FROM boards WHERE id = ?").get(id) as Row | undefined;
  if (!board) return null;

  const colRows = db
    .prepare(`SELECT * FROM "columns" WHERE board_id = ? ORDER BY position ASC, created_at ASC`)
    .all(id) as Row[];
  const cardRows = db
    .prepare(
      `SELECT c.* FROM cards c
       JOIN "columns" col ON col.id = c.column_id
       WHERE col.board_id = ? AND c.archived = 0 AND c.deleted_at IS NULL
       ORDER BY c.position ASC, c.created_at ASC`
    )
    .all(id) as Row[];
  const cards = cardRows.map(mapCard);
  attachCardDetails(db, cards);

  const columns: Column[] = colRows.map((r) => ({
    id: String(r.id),
    boardId: String(r.board_id),
    title: String(r.title),
    position: Number(r.position),
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
    cards: cards.filter((c) => c.columnId === String(r.id)),
  }));

  return {
    id: String(board.id),
    title: String(board.title),
    createdAt: Number(board.created_at),
    updatedAt: Number(board.updated_at),
    labels: getBoardLabels(db, id),
    templates: getBoardTemplates(db, id),
    columns,
  };
}

export function getArchivedCards(boardId: string): ArchivedCard[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT c.*, col.title AS column_title FROM cards c
       JOIN "columns" col ON col.id = c.column_id
       WHERE col.board_id = ? AND c.archived = 1 AND c.deleted_at IS NULL
       ORDER BY c.archived_at DESC, c.updated_at DESC`
    )
    .all(boardId) as Row[];
  const cards = rows.map((r) => ({
    ...mapCard(r),
    columnTitle: String(r.column_title),
  }));
  attachCardDetails(db, cards);
  return cards;
}

function seedStarterLabels(db: DatabaseSync, boardId: string) {
  const stmt = db.prepare(
    "INSERT INTO labels (id, board_id, name, color, created_at) VALUES (?, ?, ?, ?, ?)"
  );
  const now = Date.now();
  STARTER_LABELS.forEach(([name, color], i) => {
    stmt.run(randomUUID(), boardId, name, color, now + i);
  });
}

export function createBoard(title: string): Board {
  const db = getDb();
  const id = randomUUID();
  const now = Date.now();

  db.prepare("INSERT INTO boards (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)").run(
    id,
    title,
    now,
    now
  );

  // Every new board starts with the classic three lists and a starter label set.
  ["Todo", "Doing", "Done"].forEach((name, i) => {
    db.prepare(
      `INSERT INTO "columns" (id, board_id, title, position, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(randomUUID(), id, name, (i + 1) * 10, now, now);
  });
  seedStarterLabels(db, id);

  return getBoard(id)!;
}

export function updateBoard(id: string, title: string): Board | null {
  const res = getDb()
    .prepare("UPDATE boards SET title = ?, updated_at = ? WHERE id = ?")
    .run(title, Date.now(), id);
  return Number(res.changes) > 0 ? getBoard(id) : null;
}

export function deleteBoard(id: string): boolean {
  const res = getDb().prepare("DELETE FROM boards WHERE id = ?").run(id);
  return Number(res.changes) > 0;
}

/* ------------------------------ columns ------------------------------- */

export function createColumn(boardId: string, title: string): Column {
  const db = getDb();
  const board = db.prepare("SELECT id FROM boards WHERE id = ?").get(boardId);
  if (!board) throw new Error("Board not found");

  const maxRow = db
    .prepare(`SELECT COALESCE(MAX(position), 0) AS m FROM "columns" WHERE board_id = ?`)
    .get(boardId) as Row;
  const id = randomUUID();
  const now = Date.now();

  db.prepare(
    `INSERT INTO "columns" (id, board_id, title, position, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(id, boardId, title, Number(maxRow.m) + 10, now, now);
  touchBoard(db, boardId, now);

  return {
    id,
    boardId,
    title,
    position: Number(maxRow.m) + 10,
    createdAt: now,
    updatedAt: now,
    cards: [],
  };
}

export function updateColumn(id: string, title: string): boolean {
  const db = getDb();
  const boardId = boardIdOfColumn(db, id);
  if (!boardId) return false;
  const now = Date.now();
  db.prepare(`UPDATE "columns" SET title = ?, updated_at = ? WHERE id = ?`).run(title, now, id);
  touchBoard(db, boardId, now);
  return true;
}

export function deleteColumn(id: string): boolean {
  const db = getDb();
  const boardId = boardIdOfColumn(db, id);
  if (!boardId) return false;
  db.prepare(`DELETE FROM "columns" WHERE id = ?`).run(id);
  touchBoard(db, boardId);
  return true;
}

/* ------------------------------- cards -------------------------------- */

function insertCard(
  db: DatabaseSync,
  id: string,
  columnId: string,
  title: string,
  description: string,
  position: number,
  now: number,
  dueDate: string | null = null,
  priority: Priority | null = null
) {
  db.prepare(
    `INSERT INTO cards (id, column_id, title, description, position, created_at, updated_at, due_date, priority, archived, archived_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, NULL)`
  ).run(id, columnId, title, description, position, now, now, dueDate, priority);
}

export function getCard(id: string): Card | null {
  const db = getDb();
  const row = db.prepare("SELECT * FROM cards WHERE id = ?").get(id) as Row | undefined;
  if (!row) return null;
  const card = mapCard(row);
  attachCardDetails(db, [card]);
  return card;
}

export function createCard(
  columnId: string,
  title: string,
  description = "",
  priority: Priority | null = null
): Card {
  const db = getDb();
  const boardId = boardIdOfColumn(db, columnId);
  if (!boardId) throw new Error("List not found");

  const maxRow = db
    .prepare("SELECT COALESCE(MAX(position), 0) AS m FROM cards WHERE column_id = ?")
    .get(columnId) as Row;
  const id = randomUUID();
  const now = Date.now();
  const position = Number(maxRow.m) + 10;

  insertCard(db, id, columnId, title, description, position, now, null, priority);
  touchBoard(db, boardId, now);

  return getCard(id)!;
}

export type CardPatch = {
  title?: string;
  description?: string;
  dueDate?: string | null;
  priority?: Priority | null;
  labelIds?: string[];
};

export function updateCard(id: string, patch: CardPatch): Card | null {
  const db = getDb();
  const existing = db.prepare("SELECT * FROM cards WHERE id = ?").get(id) as Row | undefined;
  if (!existing) return null;

  const now = Date.now();
  const title = patch.title !== undefined ? patch.title : String(existing.title);
  const description =
    patch.description !== undefined ? patch.description : String(existing.description ?? "");
  const dueDate =
    patch.dueDate !== undefined ? patch.dueDate : existing.due_date ? String(existing.due_date) : null;
  const priority =
    patch.priority !== undefined ? patch.priority : toPriority(existing.priority);

  db.prepare(
    "UPDATE cards SET title = ?, description = ?, due_date = ?, priority = ?, updated_at = ? WHERE id = ?"
  ).run(title, description, dueDate, priority, now, id);

  if (patch.labelIds) {
    const boardId = boardIdOfColumn(db, String(existing.column_id));
    const valid = new Set(
      boardId
        ? (db.prepare("SELECT id FROM labels WHERE board_id = ?").all(boardId) as Row[]).map((r) =>
            String(r.id)
          )
        : []
    );
    const ids = patch.labelIds.filter((lid) => valid.has(lid));

    db.exec("BEGIN");
    try {
      db.prepare("DELETE FROM card_labels WHERE card_id = ?").run(id);
      const insert = db.prepare("INSERT OR IGNORE INTO card_labels (card_id, label_id) VALUES (?, ?)");
      ids.forEach((lid) => insert.run(id, lid));
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  }

  const boardId = boardIdOfColumn(db, String(existing.column_id));
  if (boardId) touchBoard(db, boardId, now);

  return getCard(id);
}

export function setCardArchived(id: string, archived: boolean): Card | null {
  const db = getDb();
  const existing = db.prepare("SELECT column_id FROM cards WHERE id = ?").get(id) as
    | Row
    | undefined;
  if (!existing) return null;

  const now = Date.now();
  db.prepare("UPDATE cards SET archived = ?, archived_at = ?, updated_at = ? WHERE id = ?").run(
    archived ? 1 : 0,
    archived ? now : null,
    now,
    id
  );
  const boardId = boardIdOfColumn(db, String(existing.column_id));
  if (boardId) touchBoard(db, boardId, now);
  return getCard(id);
}

// Soft delete: hidden everywhere, can be brought back with Undo.
export function setCardTrashed(id: string, trashed: boolean): Card | null {
  const db = getDb();
  const existing = db.prepare("SELECT column_id FROM cards WHERE id = ?").get(id) as
    | Row
    | undefined;
  if (!existing) return null;

  const now = Date.now();
  db.prepare("UPDATE cards SET deleted_at = ?, updated_at = ? WHERE id = ?").run(
    trashed ? now : null,
    now,
    id
  );
  const boardId = boardIdOfColumn(db, String(existing.column_id));
  if (boardId) touchBoard(db, boardId, now);
  return getCard(id);
}

// Hard delete, used by "Delete forever" in the archive.
export function deleteCard(id: string): boolean {
  const db = getDb();
  const existing = db.prepare("SELECT column_id FROM cards WHERE id = ?").get(id) as Row | undefined;
  if (!existing) return false;

  db.prepare("DELETE FROM cards WHERE id = ?").run(id);
  const boardId = boardIdOfColumn(db, String(existing.column_id));
  if (boardId) touchBoard(db, boardId);
  return true;
}

export function moveCard(cardId: string, toColumnId: string, orderedCardIds: string[]) {
  const db = getDb();
  const card = db.prepare("SELECT id FROM cards WHERE id = ?").get(cardId);
  if (!card) throw new Error("Card not found");

  const boardId = boardIdOfColumn(db, toColumnId);
  if (!boardId) throw new Error("List not found");

  const now = Date.now();
  db.exec("BEGIN");
  try {
    db.prepare("UPDATE cards SET column_id = ?, updated_at = ? WHERE id = ?").run(
      toColumnId,
      now,
      cardId
    );
    const setPosition = db.prepare("UPDATE cards SET position = ? WHERE id = ? AND column_id = ?");
    orderedCardIds.forEach((id, i) => {
      setPosition.run((i + 1) * 10, id, toColumnId);
    });
    touchBoard(db, boardId, now);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

/* ------------------------------- labels ------------------------------- */

export function createLabel(boardId: string, name: string, color: string): Label {
  const db = getDb();
  const board = db.prepare("SELECT id FROM boards WHERE id = ?").get(boardId);
  if (!board) throw new Error("Board not found");

  const id = randomUUID();
  const now = Date.now();
  db.prepare("INSERT INTO labels (id, board_id, name, color, created_at) VALUES (?, ?, ?, ?, ?)").run(
    id,
    boardId,
    name,
    color,
    now
  );
  touchBoard(db, boardId, now);
  return { id, boardId, name, color };
}

/* ------------------------------ checklist ------------------------------ */

export function addChecklistItem(cardId: string, text: string): ChecklistItem {
  const db = getDb();
  const card = db.prepare("SELECT id FROM cards WHERE id = ?").get(cardId);
  if (!card) throw new Error("Card not found");

  const maxRow = db
    .prepare("SELECT COALESCE(MAX(position), 0) AS m FROM checklist_items WHERE card_id = ?")
    .get(cardId) as Row;
  const id = randomUUID();
  const position = Number(maxRow.m) + 10;
  db.prepare(
    "INSERT INTO checklist_items (id, card_id, text, done, position, created_at) VALUES (?, ?, ?, 0, ?, ?)"
  ).run(id, cardId, text, position, Date.now());

  return { id, cardId, text, done: false, position };
}

export function updateChecklistItem(id: string, patch: { text?: string; done?: boolean }): boolean {
  const db = getDb();
  const existing = db.prepare("SELECT * FROM checklist_items WHERE id = ?").get(id) as
    | Row
    | undefined;
  if (!existing) return false;

  const text = patch.text !== undefined ? patch.text : String(existing.text);
  const done = patch.done !== undefined ? (patch.done ? 1 : 0) : Number(existing.done);
  db.prepare("UPDATE checklist_items SET text = ?, done = ? WHERE id = ?").run(text, done, id);
  return true;
}

export function deleteChecklistItem(id: string): boolean {
  const res = getDb().prepare("DELETE FROM checklist_items WHERE id = ?").run(id);
  return Number(res.changes) > 0;
}

/* ------------------------------ comments ------------------------------- */

export function addComment(cardId: string, text: string): Comment {
  const db = getDb();
  const card = db.prepare("SELECT id FROM cards WHERE id = ?").get(cardId);
  if (!card) throw new Error("Card not found");

  const id = randomUUID();
  const now = Date.now();
  db.prepare("INSERT INTO comments (id, card_id, text, created_at) VALUES (?, ?, ?, ?)").run(
    id,
    cardId,
    text,
    now
  );
  return { id, cardId, text, createdAt: now };
}

export function deleteComment(id: string): boolean {
  const res = getDb().prepare("DELETE FROM comments WHERE id = ?").run(id);
  return Number(res.changes) > 0;
}

/* ------------------------------ templates ------------------------------ */

export function createTemplateFromCard(boardId: string, cardId: string): CardTemplate {
  const db = getDb();
  const board = db.prepare("SELECT id FROM boards WHERE id = ?").get(boardId);
  if (!board) throw new Error("Board not found");

  const card = db.prepare("SELECT * FROM cards WHERE id = ?").get(cardId) as Row | undefined;
  if (!card) throw new Error("Card not found");
  const cardBoardId = boardIdOfColumn(db, String(card.column_id));
  if (cardBoardId !== boardId) throw new Error("Card is not on this board");

  const items = db
    .prepare("SELECT text FROM checklist_items WHERE card_id = ? ORDER BY position ASC, created_at ASC")
    .all(cardId) as Row[];
  const checklist = items.map((r) => String(r.text));

  const id = randomUUID();
  const now = Date.now();
  db.prepare(
    "INSERT INTO card_templates (id, board_id, title, description, checklist_json, created_at) VALUES (?, ?, ?, ?, ?, ?)"
  ).run(id, boardId, String(card.title), String(card.description ?? ""), JSON.stringify(checklist), now);
  touchBoard(db, boardId, now);

  return {
    id,
    boardId,
    title: String(card.title),
    description: String(card.description ?? ""),
    checklist,
    createdAt: now,
  };
}

export function deleteTemplate(id: string): boolean {
  const res = getDb().prepare("DELETE FROM card_templates WHERE id = ?").run(id);
  return Number(res.changes) > 0;
}

export function useTemplate(templateId: string, columnId: string): Card {
  const db = getDb();
  const template = db.prepare("SELECT * FROM card_templates WHERE id = ?").get(templateId) as
    | Row
    | undefined;
  if (!template) throw new Error("Template not found");

  const card = createCard(columnId, String(template.title), String(template.description ?? ""));
  const checklist = parseStringArray(template.checklist_json);
  const insertItem = db.prepare(
    "INSERT INTO checklist_items (id, card_id, text, done, position, created_at) VALUES (?, ?, ?, 0, ?, ?)"
  );
  const now = Date.now();
  checklist.forEach((text, i) => {
    insertItem.run(randomUUID(), card.id, text, (i + 1) * 10, now);
  });
  return getCard(card.id)!;
}

/* ----------------------------- export / import -------------------------- */

export type Backup = {
  app: "mrc-board";
  version: 1;
  exportedAt: string;
  boards: {
    id: string;
    title: string;
    createdAt: number;
    updatedAt: number;
    labels: { id: string; name: string; color: string; createdAt: number }[];
    templates: { id: string; title: string; description: string; checklist: string[]; createdAt: number }[];
    columns: {
      id: string;
      title: string;
      position: number;
      createdAt: number;
      updatedAt: number;
      cards: {
        id: string;
        title: string;
        description: string;
        position: number;
        createdAt: number;
        updatedAt: number;
        dueDate: string | null;
        priority: Priority | null;
        archived: boolean;
        archivedAt: number | null;
        labelIds: string[];
        checklist: { id: string; text: string; done: boolean; position: number }[];
        comments: { id: string; text: string; createdAt: number }[];
      }[];
    }[];
  }[];
};

export function exportData(): Backup {
  const db = getDb();
  const boardRows = db.prepare("SELECT * FROM boards ORDER BY created_at ASC").all() as Row[];

  const boards: Backup["boards"] = boardRows.map((b) => {
    const boardId = String(b.id);
    const labelRows = db
      .prepare("SELECT * FROM labels WHERE board_id = ? ORDER BY created_at ASC")
      .all(boardId) as Row[];
    const templateRows = db
      .prepare("SELECT * FROM card_templates WHERE board_id = ? ORDER BY created_at ASC")
      .all(boardId) as Row[];
    const colRows = db
      .prepare(`SELECT * FROM "columns" WHERE board_id = ? ORDER BY position ASC, created_at ASC`)
      .all(boardId) as Row[];

    return {
      id: boardId,
      title: String(b.title),
      createdAt: Number(b.created_at),
      updatedAt: Number(b.updated_at),
      labels: labelRows.map((l) => ({
        id: String(l.id),
        name: String(l.name),
        color: String(l.color),
        createdAt: Number(l.created_at),
      })),
      templates: templateRows.map((t) => ({
        id: String(t.id),
        title: String(t.title),
        description: String(t.description ?? ""),
        checklist: parseStringArray(t.checklist_json),
        createdAt: Number(t.created_at),
      })),
      columns: colRows.map((col) => {
        const colId = String(col.id);
        const cardRows = db
          .prepare(
            "SELECT * FROM cards WHERE column_id = ? AND deleted_at IS NULL ORDER BY position ASC, created_at ASC"
          )
          .all(colId) as Row[];
        return {
          id: colId,
          title: String(col.title),
          position: Number(col.position),
          createdAt: Number(col.created_at),
          updatedAt: Number(col.updated_at),
          cards: cardRows.map((c) => {
            const cardId = String(c.id);
            const labelIds = (
              db.prepare("SELECT label_id FROM card_labels WHERE card_id = ?").all(cardId) as Row[]
            ).map((r) => String(r.label_id));
            const checklist = (
              db
                .prepare("SELECT * FROM checklist_items WHERE card_id = ? ORDER BY position ASC, created_at ASC")
                .all(cardId) as Row[]
            ).map((i) => ({
              id: String(i.id),
              text: String(i.text),
              done: Number(i.done) === 1,
              position: Number(i.position),
            }));
            const comments = (
              db.prepare("SELECT * FROM comments WHERE card_id = ? ORDER BY created_at ASC").all(cardId) as Row[]
            ).map((m) => ({ id: String(m.id), text: String(m.text), createdAt: Number(m.created_at) }));

            return {
              id: cardId,
              title: String(c.title),
              description: String(c.description ?? ""),
              position: Number(c.position),
              createdAt: Number(c.created_at),
              updatedAt: Number(c.updated_at),
              dueDate: c.due_date ? String(c.due_date) : null,
              priority: toPriority(c.priority),
              archived: Number(c.archived ?? 0) === 1,
              archivedAt: c.archived_at != null ? Number(c.archived_at) : null,
              labelIds,
              checklist,
              comments,
            };
          }),
        };
      }),
    };
  });

  return { app: "mrc-board", version: 1, exportedAt: new Date().toISOString(), boards };
}

export class InvalidBackupError extends Error {
  constructor() {
    super("invalid_backup");
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function num(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function idOrRandom(value: unknown): string {
  return typeof value === "string" && value.length > 0 && value.length <= 100 ? value : randomUUID();
}

// Replaces the whole database with a backup produced by exportData().
export function importData(payload: unknown): { boards: number; cards: number } {
  if (!isRecord(payload) || !Array.isArray(payload.boards)) throw new InvalidBackupError();

  const db = getDb();
  let cardCount = 0;
  const now = Date.now();

  const insertBoard = db.prepare("INSERT INTO boards (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)");
  const insertLabel = db.prepare("INSERT INTO labels (id, board_id, name, color, created_at) VALUES (?, ?, ?, ?, ?)");
  const insertTemplate = db.prepare(
    "INSERT INTO card_templates (id, board_id, title, description, checklist_json, created_at) VALUES (?, ?, ?, ?, ?, ?)"
  );
  const insertColumn = db.prepare(
    `INSERT INTO "columns" (id, board_id, title, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`
  );
  const insertCardRow = db.prepare(
    `INSERT INTO cards (id, column_id, title, description, position, created_at, updated_at, due_date, priority, archived, archived_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`
  );
  const insertCardLabel = db.prepare("INSERT OR IGNORE INTO card_labels (card_id, label_id) VALUES (?, ?)");
  const insertItem = db.prepare(
    "INSERT INTO checklist_items (id, card_id, text, done, position, created_at) VALUES (?, ?, ?, ?, ?, ?)"
  );
  const insertComment = db.prepare("INSERT INTO comments (id, card_id, text, created_at) VALUES (?, ?, ?, ?)");

  db.exec("BEGIN");
  try {
    db.exec("DELETE FROM boards");

    for (const rawBoard of payload.boards) {
      if (!isRecord(rawBoard) || typeof rawBoard.title !== "string") throw new InvalidBackupError();
      const boardId = idOrRandom(rawBoard.id);
      insertBoard.run(boardId, rawBoard.title, num(rawBoard.createdAt, now), num(rawBoard.updatedAt, now));

      const labels = Array.isArray(rawBoard.labels) ? rawBoard.labels : [];
      const labelIds = new Set<string>();
      for (const rawLabel of labels) {
        if (!isRecord(rawLabel) || typeof rawLabel.name !== "string") continue;
        const labelId = idOrRandom(rawLabel.id);
        labelIds.add(labelId);
        insertLabel.run(labelId, boardId, rawLabel.name, str(rawLabel.color, "pink"), num(rawLabel.createdAt, now));
      }

      const templates = Array.isArray(rawBoard.templates) ? rawBoard.templates : [];
      for (const rawTemplate of templates) {
        if (!isRecord(rawTemplate) || typeof rawTemplate.title !== "string") continue;
        const checklist = Array.isArray(rawTemplate.checklist)
          ? rawTemplate.checklist.filter((v): v is string => typeof v === "string")
          : [];
        insertTemplate.run(
          idOrRandom(rawTemplate.id),
          boardId,
          rawTemplate.title,
          str(rawTemplate.description),
          JSON.stringify(checklist),
          num(rawTemplate.createdAt, now)
        );
      }

      const columns = Array.isArray(rawBoard.columns) ? rawBoard.columns : [];
      for (const rawColumn of columns) {
        if (!isRecord(rawColumn) || typeof rawColumn.title !== "string") continue;
        const columnId = idOrRandom(rawColumn.id);
        insertColumn.run(
          columnId,
          boardId,
          rawColumn.title,
          num(rawColumn.position, 10),
          num(rawColumn.createdAt, now),
          num(rawColumn.updatedAt, now)
        );

        const cards = Array.isArray(rawColumn.cards) ? rawColumn.cards : [];
        for (const rawCard of cards) {
          if (!isRecord(rawCard) || typeof rawCard.title !== "string") continue;
          const cardId = idOrRandom(rawCard.id);
          cardCount++;
          insertCardRow.run(
            cardId,
            columnId,
            rawCard.title,
            str(rawCard.description),
            num(rawCard.position, 10),
            num(rawCard.createdAt, now),
            num(rawCard.updatedAt, now),
            typeof rawCard.dueDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(rawCard.dueDate)
              ? rawCard.dueDate
              : null,
            toPriority(rawCard.priority),
            rawCard.archived === true ? 1 : 0,
            rawCard.archivedAt != null ? num(rawCard.archivedAt) : null
          );

          if (Array.isArray(rawCard.labelIds)) {
            for (const rawLabelId of rawCard.labelIds) {
              if (typeof rawLabelId === "string" && labelIds.has(rawLabelId)) {
                insertCardLabel.run(cardId, rawLabelId);
              }
            }
          }

          const checklist = Array.isArray(rawCard.checklist) ? rawCard.checklist : [];
          for (const rawItem of checklist) {
            if (!isRecord(rawItem) || typeof rawItem.text !== "string") continue;
            insertItem.run(
              idOrRandom(rawItem.id),
              cardId,
              rawItem.text,
              rawItem.done === true ? 1 : 0,
              num(rawItem.position, 10),
              now
            );
          }

          const comments = Array.isArray(rawCard.comments) ? rawCard.comments : [];
          for (const rawComment of comments) {
            if (!isRecord(rawComment) || typeof rawComment.text !== "string") continue;
            insertComment.run(idOrRandom(rawComment.id), cardId, rawComment.text, num(rawComment.createdAt, now));
          }
        }
      }
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    if (err instanceof InvalidBackupError) throw err;
    throw new InvalidBackupError();
  }

  return { boards: payload.boards.length, cards: cardCount };
}

/* ------------------------------- seed --------------------------------- */

function isoWithOffset(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

type SeedCard = {
  title: string;
  description: string;
  labels?: string[];
  dueInDays?: number;
  priority?: Priority;
  checklist?: [string, boolean][];
  comments?: [string, number][]; // text, hours ago
};

function seedIfEmpty(db: DatabaseSync) {
  const row = db.prepare("SELECT COUNT(*) AS n FROM boards").get() as Row;
  if (Number(row.n) > 0) return;

  const board = createBoard("Launch Plan 🚀");
  const labelIds = new Map(board.labels.map((l) => [l.name, l.id]));

  const samples: Record<string, SeedCard[]> = {
    Todo: [
      {
        title: "Pick a product name 🎉",
        description: "Shortlist three ideas and ask friends to vote.",
        labels: ["Brand"],
        dueInDays: 1,
        priority: "low",
      },
      {
        title: "Sketch the landing page",
        description: "Hero, features, and one big pink CTA button.",
        labels: ["Design"],
        dueInDays: 3,
        priority: "high",
        checklist: [
          ["Sketch the hero", true],
          ["Pick a headline", false],
          ["Draw the CTA button", false],
          ["Ask a friend for feedback", false],
        ],
        comments: [["First draft is looking cute! 💗", 5]],
      },
      {
        title: "Buy a domain",
        description: "Check .com and .io — then treat yourself.",
        labels: ["Ops"],
        dueInDays: -2,
        priority: "medium",
      },
    ],
    Doing: [
      {
        title: "Design the app icon",
        description: "Rounded square, pink gradient, tiny sparkle.",
        labels: ["Design", "Brand"],
        dueInDays: 0,
        priority: "high",
        checklist: [
          ["Sketch three icon directions", true],
          ["Pick the pinkest one", true],
          ["Export 32px + 512px PNGs", false],
          ["Test on a dark background", false],
        ],
        comments: [
          ["Tried the candy direction — it pops on the pink background 💗", 2],
          ["Rounding the corners a touch more (radius ~22%) made it friendlier.", 0.33],
        ],
      },
      {
        title: "Write the launch tweet",
        description: "Keep it short, add a GIF, hit send at noon.",
        labels: ["Marketing"],
        dueInDays: -1,
        priority: "medium",
        checklist: [
          ["Draft the copy", true],
          ["Add a GIF", false],
          ["Schedule for noon", false],
        ],
        comments: [["Keep it under 240 characters.", 8]],
      },
    ],
    Done: [
      {
        title: "Set up the board",
        description: "Three lists: Todo, Doing, Done.",
        labels: ["Ops"],
        checklist: [
          ["Create Todo", true],
          ["Create Doing", true],
          ["Create Done", true],
        ],
      },
      {
        title: "Pick a color palette",
        description: "Candy pink + mint + sunny yellow.",
        labels: ["Design"],
        checklist: [
          ["Pick a pink", true],
          ["Add a mint", true],
          ["Add a sunny yellow", true],
          ["Name every swatch", true],
        ],
      },
      {
        title: "Create a logo draft",
        description: "A cute little T in a rounded square.",
        labels: ["Brand"],
      },
    ],
  };

  const now = Date.now();
  const insertLabel = db.prepare(
    "INSERT OR IGNORE INTO card_labels (card_id, label_id) VALUES (?, ?)"
  );
  const insertItem = db.prepare(
    "INSERT INTO checklist_items (id, card_id, text, done, position, created_at) VALUES (?, ?, ?, ?, ?, ?)"
  );
  const insertCommentRow = db.prepare(
    "INSERT INTO comments (id, card_id, text, created_at) VALUES (?, ?, ?, ?)"
  );
  const insertTemplate = db.prepare(
    "INSERT INTO card_templates (id, board_id, title, description, checklist_json, created_at) VALUES (?, ?, ?, ?, ?, ?)"
  );

  db.exec("BEGIN");
  try {
    for (const [listName, cards] of Object.entries(samples)) {
      const col = board.columns.find((c) => c.title === listName);
      if (!col) continue;
      cards.forEach((sample, i) => {
        const cardId = randomUUID();
        insertCard(
          db,
          cardId,
          col.id,
          sample.title,
          sample.description,
          (i + 1) * 10,
          now,
          sample.dueInDays !== undefined ? isoWithOffset(sample.dueInDays) : null,
          sample.priority ?? null
        );
        (sample.labels ?? []).forEach((name) => {
          const labelId = labelIds.get(name);
          if (labelId) insertLabel.run(cardId, labelId);
        });
        (sample.checklist ?? []).forEach(([text, done], j) => {
          insertItem.run(randomUUID(), cardId, text, done ? 1 : 0, (j + 1) * 10, now);
        });
        (sample.comments ?? []).forEach(([text, hoursAgo]) => {
          insertCommentRow.run(randomUUID(), cardId, text, now - Math.round(hoursAgo * 3600 * 1000));
        });
      });
    }

    const templates: [string, string, string[]][] = [
      ["Bug report", "Steps, expected, actual", ["Steps to reproduce", "Expected behaviour", "Actual behaviour"]],
      ["Weekly review", "Wins, blockers, next week", ["Wins this week", "Blockers", "Top 3 for next week"]],
      ["Launch checklist", "10-step launch day plan", ["Freeze features", "Write changelog", "Publish post", "Tell friends"]],
    ];
    templates.forEach(([title, description, checklist], i) => {
      insertTemplate.run(randomUUID(), board.id, title, description, JSON.stringify(checklist), now + i);
    });

    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}
