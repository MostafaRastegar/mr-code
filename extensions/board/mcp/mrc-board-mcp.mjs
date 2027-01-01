#!/usr/bin/env node
// mrc-board MCP server — stdio, zero dependencies.
// Talks directly to the mrc-board SQLite database (node:sqlite), so it works
// even when the mrc-board web app / VS Code webview is not running.
//
// DB path: MRC_BOARD_DB_PATH env, or <cwd>/.opencode/mrc-board/board.db.

import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const DB_PATH = process.env.MRC_BOARD_DB_PATH
  ? path.resolve(process.env.MRC_BOARD_DB_PATH)
  : path.resolve(process.cwd(), ".opencode", "mrc-board", "board.db");

const PRIORITIES = ["low", "medium", "high"];
const LABEL_COLORS = ["pink", "purple", "yellow", "mint", "sky", "peach"];

let db = null;
function getDb() {
  if (db) return db;
  if (!fs.existsSync(DB_PATH)) {
    throw new Error(
      `mrc-board database not found at ${DB_PATH}. Open the mrc-board view in VS Code once (so it creates .opencode/mrc-board/board.db) or set MRC_BOARD_DB_PATH.`
    );
  }
  db = new DatabaseSync(DB_PATH);
  db.exec("PRAGMA busy_timeout = 5000;");
  db.exec("PRAGMA foreign_keys = ON;");
  ensureShortIds(db);
  return db;
}

/* ------------------------------- helpers ------------------------------- */

function parseShortId(value) {
  const match = /^C-(\d+)$/i.exec(String(value ?? "").trim());
  if (!match) return null;
  const n = Number(match[1]);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function formatShortId(n) {
  return `C-${n}`;
}

function normalizeShortId(value) {
  const n = parseShortId(value);
  return n === null ? null : formatShortId(n);
}

function ensureShortIds(db) {
  const cols = db.prepare('PRAGMA table_info("cards")').all();
  if (!cols.some((c) => String(c.name) === "short_id")) {
    try {
      db.exec('ALTER TABLE "cards" ADD COLUMN short_id TEXT');
    } catch (err) {
      const again = db.prepare('PRAGMA table_info("cards")').all();
      if (!again.some((c) => String(c.name) === "short_id")) throw err;
    }
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_cards_short_id ON cards(short_id);
  `);

  db.exec("BEGIN IMMEDIATE");
  try {
    const rows = db.prepare("SELECT id, short_id FROM cards").all();
    let max = 0;
    for (const r of rows) {
      const n = r.short_id ? parseShortId(r.short_id) : null;
      if (n !== null && n > max) max = n;
    }
    const seqRow = db.prepare("SELECT value FROM meta WHERE key = 'card_short_id_seq'").get();
    let seq = Math.max(max, seqRow ? Number(seqRow.value) || 0 : 0);
    const missing = db
      .prepare(
        "SELECT id FROM cards WHERE short_id IS NULL OR short_id = '' ORDER BY created_at ASC, rowid ASC"
      )
      .all();
    const update = db.prepare("UPDATE cards SET short_id = ? WHERE id = ?");
    for (const r of missing) {
      seq += 1;
      update.run(formatShortId(seq), String(r.id));
    }
    db.prepare(
      "INSERT INTO meta (key, value) VALUES ('card_short_id_seq', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
    ).run(String(seq));
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

function allocateShortId(db) {
  const row = db
    .prepare(
      `INSERT INTO meta (key, value) VALUES ('card_short_id_seq', '1')
       ON CONFLICT(key) DO UPDATE SET value = CAST(value AS INTEGER) + 1
       RETURNING value`
    )
    .get();
  return formatShortId(Number(row.value));
}

function resolveCardRef(db, ref) {
  const direct = db.prepare("SELECT id FROM cards WHERE id = ?").get(ref);
  if (direct) return String(direct.id);
  const normalized = normalizeShortId(ref);
  if (!normalized) return null;
  const byShort = db.prepare("SELECT id FROM cards WHERE UPPER(short_id) = ?").get(normalized);
  return byShort ? String(byShort.id) : null;
}

function requireCardRow(db, ref, label = "Card not found") {
  const id = resolveCardRef(db, ref);
  const row = id ? db.prepare("SELECT * FROM cards WHERE id = ?").get(id) : undefined;
  if (!row) throw new Error(`${label}: ${ref}`);
  return row;
}

function touchBoard(db, boardId) {
  if (boardId) db.prepare("UPDATE boards SET updated_at = ? WHERE id = ?").run(Date.now(), boardId);
}

function boardIdOfColumn(db, columnId) {
  const row = db.prepare('SELECT board_id FROM "columns" WHERE id = ?').get(columnId);
  return row ? String(row.board_id) : null;
}

function boardIdOfCard(db, cardId) {
  const row = db
    .prepare('SELECT col.board_id AS board_id FROM cards c JOIN "columns" col ON col.id = c.column_id WHERE c.id = ?')
    .get(cardId);
  return row ? String(row.board_id) : null;
}

function attach(db, cards) {
  if (cards.length === 0) return;
  const ids = cards.map((c) => c.id);
  const marks = ids.map(() => "?").join(",");
  const labels = db
    .prepare(
      `SELECT cl.card_id, l.id, l.name, l.color FROM card_labels cl JOIN labels l ON l.id = cl.label_id
       WHERE cl.card_id IN (${marks}) ORDER BY l.created_at ASC, l.name ASC`
    )
    .all(...ids);
  const items = db
    .prepare(`SELECT * FROM checklist_items WHERE card_id IN (${marks}) ORDER BY position ASC, created_at ASC`)
    .all(...ids);
  const comments = db
    .prepare(`SELECT * FROM comments WHERE card_id IN (${marks}) ORDER BY created_at ASC`)
    .all(...ids);
  for (const card of cards) {
    card._labels = labels
      .filter((l) => l.card_id === card.id)
      .map((l) => ({ id: l.id, name: l.name, color: l.color }));
    card._checklist = items
      .filter((i) => i.card_id === card.id)
      .map((i) => ({ id: i.id, text: i.text, done: Number(i.done) === 1 }));
    card._comments = comments
      .filter((c) => c.card_id === card.id)
      .map((c) => ({ id: c.id, text: c.text, createdAt: Number(c.created_at) }));
  }
}

function formatCard(card) {
  return {
    id: card.id,
    shortId: card.short_id ? String(card.short_id) : "",
    title: card.title,
    description: card.description ?? "",
    dueDate: card.due_date ?? null,
    priority: card.priority ?? null,
    labels: card._labels ?? [],
    checklist: card._checklist ?? [],
    comments: card._comments ?? [],
  };
}

function getCardRow(db, cardRef) {
  const id = resolveCardRef(db, cardRef);
  const row = id ? db.prepare("SELECT * FROM cards WHERE id = ?").get(id) : undefined;
  if (!row) throw new Error(`Card not found: ${cardRef}`);
  const card = { ...row };
  attach(db, [card]);
  return card;
}

function requireString(args, key) {
  const value = args?.[key];
  if (typeof value !== "string" || !value.trim()) throw new Error(`"${key}" is required`);
  return value.trim();
}

function optionalString(args, key) {
  const value = args?.[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") throw new Error(`"${key}" must be a string`);
  return value;
}

function optionalDate(args, key) {
  const value = args?.[key];
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error(`"${key}" must be YYYY-MM-DD or null`);
  }
  return value;
}

function optionalPriority(args, key) {
  const value = args?.[key];
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== "string" || !PRIORITIES.includes(value)) {
    throw new Error(`"${key}" must be one of: low, medium, high (or null)`);
  }
  return value;
}

/* ------------------------------- actions -------------------------------- */

function listBoards() {
  const db = getDb();
  return db
    .prepare(
      `SELECT b.id, b.title, COUNT(c.id) AS cardCount
       FROM boards b
       LEFT JOIN "columns" col ON col.board_id = b.id
       LEFT JOIN cards c ON c.column_id = col.id AND c.archived = 0 AND c.deleted_at IS NULL
       GROUP BY b.id ORDER BY b.updated_at DESC`
    )
    .all()
    .map((r) => ({ id: r.id, title: r.title, cardCount: Number(r.cardCount) }));
}

function createBoard(args) {
  const db = getDb();
  const title = requireString(args, "title");
  const boardId = randomUUID();
  const now = Date.now();
  db.prepare("INSERT INTO boards (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)").run(
    boardId,
    title,
    now,
    now
  );
  const lists = [];
  ["Todo", "Doing", "Done"].forEach((name, i) => {
    const id = randomUUID();
    db.prepare(
      'INSERT INTO "columns" (id, board_id, title, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(id, boardId, name, (i + 1) * 10, now, now);
    lists.push({ id, title: name });
  });
  const starter = [
    ["Design", "pink"],
    ["Brand", "purple"],
    ["Marketing", "yellow"],
    ["Ops", "mint"],
  ];
  const insertLabel = db.prepare(
    "INSERT INTO labels (id, board_id, name, color, created_at) VALUES (?, ?, ?, ?, ?)"
  );
  starter.forEach(([name, color], i) => insertLabel.run(randomUUID(), boardId, name, color, now + i));
  return { id: boardId, title, lists };
}

// Same lazy rule as the board app: cards that sat in a "Done" list longer than
// the board's auto_archive_days are moved to the archive on read.
function autoArchive(db, boardId) {
  try {
    const cols = db.prepare('PRAGMA table_info("boards")').all();
    if (!cols.some((c) => c.name === "auto_archive_days")) return;
    const b = db.prepare("SELECT auto_archive_days FROM boards WHERE id = ?").get(boardId);
    const days = Number(b?.auto_archive_days ?? 0);
    if (!Number.isFinite(days) || days <= 0) return;
    const now = Date.now();
    const cutoff = now - days * 24 * 60 * 60 * 1000;
    const res = db
      .prepare(
        `UPDATE cards SET archived = 1, archived_at = ?, updated_at = ?
         WHERE archived = 0 AND deleted_at IS NULL AND updated_at < ?
           AND column_id IN (SELECT id FROM "columns" WHERE board_id = ? AND lower(trim(title)) = 'done')`
      )
      .run(now, now, cutoff, boardId);
    if (Number(res.changes ?? 0) > 0) touchBoard(db, boardId);
  } catch {
    // housekeeping must never break reads
  }
}

function resolveBoard(db, boardId) {
  const board = boardId
    ? db.prepare("SELECT * FROM boards WHERE id = ?").get(boardId)
    : db.prepare("SELECT * FROM boards ORDER BY updated_at DESC LIMIT 1").get();
  if (!board) throw new Error(boardId ? `Board not found: ${boardId}` : "No boards yet");
  return board;
}

function getBoard(args) {
  const db = getDb();
  const boardId = optionalString(args, "boardId");
  const board = resolveBoard(db, boardId);
  autoArchive(db, board.id);

  // Optional per-column limit: only the newest `limit` cards per list are
  // returned (plus `total` counts). Omit for the full board (old behaviour).
  const rawLimit = args?.limit;
  const limit =
    typeof rawLimit === "number" && Number.isFinite(rawLimit) && rawLimit > 0
      ? Math.floor(rawLimit)
      : null;

  const cols = db
    .prepare('SELECT * FROM "columns" WHERE board_id = ? ORDER BY position ASC, created_at ASC')
    .all(board.id);
  const cards = db
    .prepare(
      `SELECT c.* FROM cards c JOIN "columns" col ON col.id = c.column_id
       WHERE col.board_id = ? AND c.archived = 0 AND c.deleted_at IS NULL
       ORDER BY c.position ASC, c.created_at ASC`
    )
    .all(board.id)
    .map((c) => ({ ...c }));
  attach(db, cards);

  const archivedAll = db
    .prepare(
      `SELECT c.*, col.title AS column_title FROM cards c JOIN "columns" col ON col.id = c.column_id
       WHERE col.board_id = ? AND c.archived = 1 AND c.deleted_at IS NULL
       ORDER BY c.archived_at DESC`
    )
    .all(board.id)
    .map((c) => ({ ...c }));
  const archived = limit ? archivedAll.slice(0, limit) : archivedAll;
  attach(db, archived);

  const labels = db
    .prepare("SELECT id, name, color FROM labels WHERE board_id = ? ORDER BY created_at ASC")
    .all(board.id);
  const templates = db
    .prepare("SELECT id, title, description, checklist_json FROM card_templates WHERE board_id = ? ORDER BY created_at ASC")
    .all(board.id)
    .map((t) => ({
      id: t.id,
      title: t.title,
      description: t.description ?? "",
      checklist: (() => {
        try {
          const parsed = JSON.parse(t.checklist_json);
          return Array.isArray(parsed) ? parsed : [];
        } catch {
          return [];
        }
      })(),
    }));

  const columns = cols.map((c) => {
    const all = cards.filter((card) => card.column_id === c.id);
    return {
      id: c.id,
      title: c.title,
      total: all.length,
      cards: (limit ? all.slice(-limit) : all).map(formatCard),
    };
  });
  const boardTotal = columns.reduce((n, c) => n + c.total, 0);
  const truncated = limit != null && columns.some((c) => c.total > c.cards.length);

  return {
    board: {
      id: board.id,
      title: board.title,
      totalCards: boardTotal,
      labels,
      templates,
      columns,
    },
    archivedCount: archivedAll.length,
    archived: archived.map((card) => ({ ...formatCard(card), columnTitle: card.column_title })),
    ...(truncated
      ? {
          hint: `Some lists have more than ${limit} cards (see each column's "total"). Use list_cards({ boardId, columnId, offset, limit }) to page through older cards, or increase limit.`,
        }
      : {}),
  };
}

function listCards(args) {
  const db = getDb();
  const boardId = optionalString(args, "boardId");
  const board = resolveBoard(db, boardId);
  autoArchive(db, board.id);

  const columnId = optionalString(args, "columnId");
  if (columnId && !db.prepare('SELECT id FROM "columns" WHERE id = ? AND board_id = ?').get(columnId, board.id)) {
    throw new Error(`List not found in this board: ${columnId}`);
  }

  const offset = Math.max(0, Math.floor(Number(args?.offset ?? 0)) || 0);
  const rawLimit = Number(args?.limit ?? 50);
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.floor(rawLimit), 500) : 50;
  const query = optionalString(args, "query")?.trim().toLowerCase();

  const rows = db
    .prepare(
      `SELECT c.*, col.title AS column_title
       FROM cards c JOIN "columns" col ON col.id = c.column_id
       WHERE col.board_id = ? AND c.archived = 0 AND c.deleted_at IS NULL
         ${columnId ? "AND c.column_id = ?" : ""}
       ORDER BY col.position ASC, col.created_at ASC, c.position ASC, c.created_at ASC`
    )
    .all(...(columnId ? [board.id, columnId] : [board.id]))
    .map((c) => ({ ...c }));

  let filtered = rows;
  if (query) {
    attach(db, rows);
    filtered = rows.filter(
      (c) =>
        String(c.title).toLowerCase().includes(query) ||
        String(c.description ?? "").toLowerCase().includes(query) ||
        String(c.short_id ?? "").toLowerCase().includes(query) ||
        String(c.id).toLowerCase().includes(query) ||
        (c._labels ?? []).some((l) => String(l.name).toLowerCase().includes(query))
    );
  } else {
    attach(db, rows);
  }

  const page = filtered.slice(offset, offset + limit);
  return {
    boardId: board.id,
    columnId: columnId ?? null,
    total: filtered.length,
    offset,
    limit,
    hasMore: offset + page.length < filtered.length,
    cards: page.map((c) => ({
      columnId: c.column_id,
      columnTitle: c.column_title,
      ...formatCard(c),
    })),
  };
}

function searchCards(args) {
  const db = getDb();
  const query = requireString(args, "query").toLowerCase();
  const boardId = optionalString(args, "boardId");
  const rows = db
    .prepare(
      `SELECT c.*, col.title AS column_title, b.id AS board_id, b.title AS board_title
       FROM cards c
       JOIN "columns" col ON col.id = c.column_id
       JOIN boards b ON b.id = col.board_id
       WHERE c.archived = 0 AND c.deleted_at IS NULL ${boardId ? "AND b.id = ?" : ""}
       ORDER BY b.updated_at DESC, col.position ASC, c.position ASC`
    )
    .all(...(boardId ? [boardId] : []))
    .map((c) => ({ ...c }));
  attach(db, rows);
  return rows
    .filter(
      (c) =>
        c.title.toLowerCase().includes(query) ||
        String(c.description ?? "").toLowerCase().includes(query) ||
        String(c.short_id ?? "").toLowerCase().includes(query) ||
        String(c.id).toLowerCase().includes(query) ||
        (c._labels ?? []).some((l) => l.name.toLowerCase().includes(query))
    )
    .map((c) => ({
      boardId: c.board_id,
      boardTitle: c.board_title,
      columnId: c.column_id,
      columnTitle: c.column_title,
      ...formatCard(c),
    }));
}

function getCard(args) {
  const db = getDb();
  const cardRef = requireString(args, "cardId");
  const id = resolveCardRef(db, cardRef);
  const row = id
    ? db
        .prepare(
          `SELECT c.*, col.title AS column_title, col.board_id AS board_id, b.title AS board_title
           FROM cards c
           JOIN "columns" col ON col.id = c.column_id
           JOIN boards b ON b.id = col.board_id
           WHERE c.id = ?`
        )
        .get(id)
    : undefined;
  if (!row) throw new Error(`Card not found: ${cardRef}`);
  const card = { ...row };
  attach(db, [card]);
  return {
    boardId: card.board_id,
    boardTitle: card.board_title,
    columnId: card.column_id,
    columnTitle: card.column_title,
    archived: Number(card.archived ?? 0) === 1,
    trashed: card.deleted_at != null,
    ...formatCard(card),
  };
}

function createCard(args) {
  const db = getDb();
  const columnId = requireString(args, "columnId");
  const title = requireString(args, "title");
  const description = optionalString(args, "description") ?? "";
  const priority = optionalPriority(args, "priority") ?? null;
  const dueDate = optionalDate(args, "dueDate") ?? null;

  const boardId = boardIdOfColumn(db, columnId);
  if (!boardId) throw new Error(`List not found: ${columnId}`);

  const max = db
    .prepare("SELECT COALESCE(MAX(position), 0) AS m FROM cards WHERE column_id = ?")
    .get(columnId);
  const id = randomUUID();
  const now = Date.now();
  const shortId = allocateShortId(db);
  db.prepare(
    `INSERT INTO cards (id, short_id, column_id, title, description, position, created_at, updated_at, due_date, priority, archived, archived_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, NULL)`
  ).run(id, shortId, columnId, title, description, Number(max.m) + 10, now, now, dueDate, priority);
  touchBoard(db, boardId);
  return formatCard(getCardRow(db, id));
}

function updateCard(args) {
  const db = getDb();
  const cardRef = requireString(args, "cardId");
  const existing = requireCardRow(db, cardRef);
  const cardId = existing.id;

  const title = args?.title !== undefined ? requireString(args, "title") : existing.title;
  const description =
    args?.description !== undefined ? String(args.description ?? "") : existing.description ?? "";
  const dueDate =
    args?.dueDate !== undefined
      ? optionalDate(args, "dueDate")
      : existing.due_date ?? null;
  const priority =
    args?.priority !== undefined
      ? optionalPriority(args, "priority")
      : existing.priority ?? null;

  const now = Date.now();
  db.prepare(
    "UPDATE cards SET title = ?, description = ?, due_date = ?, priority = ?, updated_at = ? WHERE id = ?"
  ).run(title, description, dueDate, priority, now, cardId);

  if (args?.labelIds !== undefined) {
    if (!Array.isArray(args.labelIds)) throw new Error('"labelIds" must be an array of label ids');
    const boardId = boardIdOfColumn(db, existing.column_id);
    const valid = new Set(
      db.prepare("SELECT id FROM labels WHERE board_id = ?").all(boardId).map((r) => r.id)
    );
    const ids = args.labelIds.filter((id) => typeof id === "string" && valid.has(id));
    db.exec("BEGIN");
    try {
      db.prepare("DELETE FROM card_labels WHERE card_id = ?").run(cardId);
      const ins = db.prepare("INSERT OR IGNORE INTO card_labels (card_id, label_id) VALUES (?, ?)");
      for (const id of ids) ins.run(cardId, id);
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  }

  touchBoard(db, boardIdOfColumn(db, existing.column_id));
  return formatCard(getCardRow(db, cardId));
}

function moveCard(args) {
  const db = getDb();
  const cardRef = requireString(args, "cardId");
  const toColumnId = requireString(args, "toColumnId");
  const card = requireCardRow(db, cardRef);
  const cardId = card.id;
  if (!boardIdOfColumn(db, toColumnId)) throw new Error(`List not found: ${toColumnId}`);

  const target = db
    .prepare(
      `SELECT id FROM cards WHERE column_id = ? AND archived = 0 AND deleted_at IS NULL AND id != ?
       ORDER BY position ASC, created_at ASC`
    )
    .all(toColumnId, cardId)
    .map((r) => r.id);

  let index = args?.toIndex;
  if (index === undefined || index === null) index = target.length;
  if (typeof index !== "number" || !Number.isFinite(index)) throw new Error('"toIndex" must be a number');
  index = Math.max(0, Math.min(target.length, Math.trunc(index)));
  target.splice(index, 0, cardId);

  const now = Date.now();
  const fromBoard = boardIdOfColumn(db, card.column_id);
  const toBoard = boardIdOfColumn(db, toColumnId);
  db.exec("BEGIN");
  try {
    db.prepare("UPDATE cards SET column_id = ?, updated_at = ? WHERE id = ?").run(toColumnId, now, cardId);
    const setPos = db.prepare("UPDATE cards SET position = ? WHERE id = ? AND column_id = ?");
    target.forEach((id, i) => setPos.run((i + 1) * 10, id, toColumnId));
    touchBoard(db, toBoard);
    if (fromBoard && fromBoard !== toBoard) touchBoard(db, fromBoard);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  return { cardId, toColumnId, toIndex: index, order: target };
}

function createList(args) {
  const db = getDb();
  const boardId = requireString(args, "boardId");
  const title = requireString(args, "title");
  if (!db.prepare("SELECT id FROM boards WHERE id = ?").get(boardId)) {
    throw new Error(`Board not found: ${boardId}`);
  }
  const max = db
    .prepare('SELECT COALESCE(MAX(position), 0) AS m FROM "columns" WHERE board_id = ?')
    .get(boardId);
  const id = randomUUID();
  const now = Date.now();
  db.prepare(
    'INSERT INTO "columns" (id, board_id, title, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(id, boardId, title, Number(max.m) + 10, now, now);
  touchBoard(db, boardId);
  return { id, boardId, title };
}

function renameList(args) {
  const db = getDb();
  const columnId = requireString(args, "columnId");
  const title = requireString(args, "title");
  const boardId = boardIdOfColumn(db, columnId);
  if (!boardId) throw new Error(`List not found: ${columnId}`);
  const now = Date.now();
  db.prepare('UPDATE "columns" SET title = ?, updated_at = ? WHERE id = ?').run(title, now, columnId);
  touchBoard(db, boardId);
  return { columnId, title };
}

function addChecklistItem(args) {
  const db = getDb();
  const cardRef = requireString(args, "cardId");
  const text = requireString(args, "text");
  const cardId = requireCardRow(db, cardRef).id;
  const max = db
    .prepare("SELECT COALESCE(MAX(position), 0) AS m FROM checklist_items WHERE card_id = ?")
    .get(cardId);
  const id = randomUUID();
  db.prepare(
    "INSERT INTO checklist_items (id, card_id, text, done, position, created_at) VALUES (?, ?, ?, 0, ?, ?)"
  ).run(id, cardId, text, Number(max.m) + 10, Date.now());
  return { id, cardId, text, done: false };
}

function setChecklistDone(args) {
  const db = getDb();
  const itemId = requireString(args, "itemId");
  const done = args?.done;
  const existing = db.prepare("SELECT * FROM checklist_items WHERE id = ?").get(itemId);
  if (!existing) throw new Error(`Checklist item not found: ${itemId}`);
  const next = typeof done === "boolean" ? (done ? 1 : 0) : (Number(existing.done) === 1 ? 0 : 1);
  db.prepare("UPDATE checklist_items SET done = ? WHERE id = ?").run(next, itemId);
  return { id: itemId, done: next === 1 };
}

function addComment(args) {
  const db = getDb();
  const cardRef = requireString(args, "cardId");
  const text = requireString(args, "text");
  const cardId = requireCardRow(db, cardRef).id;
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

function createLabel(args) {
  const db = getDb();
  const boardId = requireString(args, "boardId");
  const name = requireString(args, "name");
  const color = args?.color ?? "pink";
  if (!LABEL_COLORS.includes(color)) {
    throw new Error(`"color" must be one of: ${LABEL_COLORS.join(", ")}`);
  }
  if (!db.prepare("SELECT id FROM boards WHERE id = ?").get(boardId)) {
    throw new Error(`Board not found: ${boardId}`);
  }
  const id = randomUUID();
  db.prepare("INSERT INTO labels (id, board_id, name, color, created_at) VALUES (?, ?, ?, ?, ?)").run(
    id,
    boardId,
    name,
    color,
    Date.now()
  );
  touchBoard(db, boardId);
  return { id, boardId, name, color };
}

function setArchived(args) {
  const db = getDb();
  const cardRef = requireString(args, "cardId");
  const archived = args?.archived;
  if (typeof archived !== "boolean") throw new Error('"archived" must be true or false');
  const existing = requireCardRow(db, cardRef);
  const cardId = existing.id;
  const now = Date.now();
  db.prepare("UPDATE cards SET archived = ?, archived_at = ?, updated_at = ? WHERE id = ?").run(
    archived ? 1 : 0,
    archived ? now : null,
    now,
    cardId
  );
  touchBoard(db, boardIdOfColumn(db, existing.column_id));
  return { cardId, archived };
}

function setTrashed(args) {
  const db = getDb();
  const cardRef = requireString(args, "cardId");
  const trashed = args?.trashed;
  if (typeof trashed !== "boolean") throw new Error('"trashed" must be true or false');
  const existing = requireCardRow(db, cardRef);
  const cardId = existing.id;
  const now = Date.now();
  db.prepare("UPDATE cards SET deleted_at = ?, updated_at = ? WHERE id = ?").run(
    trashed ? now : null,
    now,
    cardId
  );
  touchBoard(db, boardIdOfColumn(db, existing.column_id));
  return { cardId, trashed };
}

function useTemplate(args) {
  const db = getDb();
  const templateId = requireString(args, "templateId");
  const columnId = requireString(args, "columnId");
  const template = db.prepare("SELECT * FROM card_templates WHERE id = ?").get(templateId);
  if (!template) throw new Error(`Template not found: ${templateId}`);
  const boardId = boardIdOfColumn(db, columnId);
  if (!boardId) throw new Error(`List not found: ${columnId}`);

  const card = createCard({ columnId, title: template.title, description: template.description ?? "" });
  let checklist = [];
  try {
    const parsed = JSON.parse(template.checklist_json);
    if (Array.isArray(parsed)) checklist = parsed.filter((v) => typeof v === "string");
  } catch {
    checklist = [];
  }
  const ins = db.prepare(
    "INSERT INTO checklist_items (id, card_id, text, done, position, created_at) VALUES (?, ?, ?, 0, ?, ?)"
  );
  const now = Date.now();
  checklist.forEach((text, i) => ins.run(randomUUID(), card.id, text, (i + 1) * 10, now));
  return formatCard(getCardRow(db, card.id));
}

/* ------------------------------- MCP tools ------------------------------- */

const TOOLS = [
  {
    name: "list_boards",
    description: "List all mrc-board boards with their card counts. Start here when you need a boardId.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "create_board",
    description: "Create a new board with the default lists (Todo, Doing, Done) and starter labels.",
    inputSchema: {
      type: "object",
      properties: { title: { type: "string" } },
      required: ["title"],
      additionalProperties: false,
    },
  },
  {
    name: "get_board",
    description:
      "Read a board: lists (columns), cards (title, description, due date, priority, labels, checklist, comments), labels, templates and archived cards. Defaults to the most recently updated board. On large boards pass limit (e.g. 50) to get only the newest N cards per list plus each list's total, then page older cards with list_cards.",
    inputSchema: {
      type: "object",
      properties: {
        boardId: { type: "string", description: "Board id. Omit for the latest board." },
        limit: {
          type: "integer",
          minimum: 1,
          description: "Optional: only the newest N cards per list (each list still reports its full total).",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "list_cards",
    description:
      "Page through active cards of a board or a single list without loading the whole board. Returns a slice in list order (oldest first) with total/hasMore; supports an optional text query.",
    inputSchema: {
      type: "object",
      properties: {
        boardId: { type: "string", description: "Board id. Omit for the latest board." },
        columnId: { type: "string", description: "Optional: restrict to one list." },
        query: { type: "string", description: "Optional: match title, description or label name." },
        offset: { type: "integer", minimum: 0, description: "Cards to skip (default 0)." },
        limit: { type: "integer", minimum: 1, maximum: 500, description: "Page size (default 50)." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_card",
    description:
      'Read a single card by its short ID (e.g. "C-12") or full UUID, including its list/board and archived state.',
    inputSchema: {
      type: "object",
      properties: {
        cardId: { type: "string", description: 'Short card ID like "C-12" or the full UUID.' },
      },
      required: ["cardId"],
      additionalProperties: false,
    },
  },
  {
    name: "search_cards",
    description: "Search active cards by title, description, label name, short ID or UUID (case-insensitive).",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        boardId: { type: "string", description: "Optional: restrict to one board." },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "create_card",
    description: "Create a card at the bottom of a list.",
    inputSchema: {
      type: "object",
      properties: {
        columnId: { type: "string" },
        title: { type: "string" },
        description: { type: "string" },
        dueDate: { type: "string", description: "YYYY-MM-DD" },
        priority: { type: "string", enum: PRIORITIES },
      },
      required: ["columnId", "title"],
      additionalProperties: false,
    },
  },
  {
    name: "update_card",
    description: "Update a card's title, description, due date, priority or labels. Omit fields to keep them; pass null to clear dueDate/priority.",
    inputSchema: {
      type: "object",
      properties: {
        cardId: { type: "string" },
        title: { type: "string" },
        description: { type: "string" },
        dueDate: { type: ["string", "null"], description: "YYYY-MM-DD or null" },
        priority: { type: ["string", "null"], enum: ["low", "medium", "high", null] },
        labelIds: { type: "array", items: { type: "string" } },
      },
      required: ["cardId"],
      additionalProperties: false,
    },
  },
  {
    name: "move_card",
    description: "Move a card to another list and/or position (0-based index in the target list; omitted = end).",
    inputSchema: {
      type: "object",
      properties: {
        cardId: { type: "string" },
        toColumnId: { type: "string" },
        toIndex: { type: "integer", minimum: 0 },
      },
      required: ["cardId", "toColumnId"],
      additionalProperties: false,
    },
  },
  {
    name: "create_list",
    description: "Create a new list (column) at the end of a board.",
    inputSchema: {
      type: "object",
      properties: { boardId: { type: "string" }, title: { type: "string" } },
      required: ["boardId", "title"],
      additionalProperties: false,
    },
  },
  {
    name: "rename_list",
    description: "Rename a list (column).",
    inputSchema: {
      type: "object",
      properties: { columnId: { type: "string" }, title: { type: "string" } },
      required: ["columnId", "title"],
      additionalProperties: false,
    },
  },
  {
    name: "add_checklist_item",
    description: "Add a checklist item to a card.",
    inputSchema: {
      type: "object",
      properties: { cardId: { type: "string" }, text: { type: "string" } },
      required: ["cardId", "text"],
      additionalProperties: false,
    },
  },
  {
    name: "set_checklist_done",
    description: "Tick or untick a checklist item. Omit done to toggle it.",
    inputSchema: {
      type: "object",
      properties: { itemId: { type: "string" }, done: { type: "boolean" } },
      required: ["itemId"],
      additionalProperties: false,
    },
  },
  {
    name: "add_comment",
    description: "Add a comment to a card.",
    inputSchema: {
      type: "object",
      properties: { cardId: { type: "string" }, text: { type: "string" } },
      required: ["cardId", "text"],
      additionalProperties: false,
    },
  },
  {
    name: "create_label",
    description: "Create a label on a board.",
    inputSchema: {
      type: "object",
      properties: {
        boardId: { type: "string" },
        name: { type: "string" },
        color: { type: "string", enum: LABEL_COLORS },
      },
      required: ["boardId", "name"],
      additionalProperties: false,
    },
  },
  {
    name: "archive_card",
    description: "Archive or restore a card (archived cards are hidden from the board but kept in the archive).",
    inputSchema: {
      type: "object",
      properties: { cardId: { type: "string" }, archived: { type: "boolean" } },
      required: ["cardId", "archived"],
      additionalProperties: false,
    },
  },
  {
    name: "trash_card",
    description: "Soft-delete a card (hidden everywhere, recoverable with trashed:false — this is what the app's Undo does).",
    inputSchema: {
      type: "object",
      properties: { cardId: { type: "string" }, trashed: { type: "boolean" } },
      required: ["cardId", "trashed"],
      additionalProperties: false,
    },
  },
  {
    name: "use_template",
    description: "Create a card from a board template at the bottom of a list.",
    inputSchema: {
      type: "object",
      properties: { templateId: { type: "string" }, columnId: { type: "string" } },
      required: ["templateId", "columnId"],
      additionalProperties: false,
    },
  },
];

const HANDLERS = {
  list_boards: () => listBoards(),
  create_board: (args) => createBoard(args),
  get_board: (args) => getBoard(args),
  list_cards: (args) => listCards(args),
  get_card: (args) => getCard(args),
  search_cards: (args) => searchCards(args),
  create_card: (args) => createCard(args),
  update_card: (args) => updateCard(args),
  move_card: (args) => moveCard(args),
  create_list: (args) => createList(args),
  rename_list: (args) => renameList(args),
  add_checklist_item: (args) => addChecklistItem(args),
  set_checklist_done: (args) => setChecklistDone(args),
  add_comment: (args) => addComment(args),
  create_label: (args) => createLabel(args),
  archive_card: (args) => setArchived(args),
  trash_card: (args) => setTrashed(args),
  use_template: (args) => useTemplate(args),
};

/* ----------------------------- stdio transport -------------------------- */

function send(payload) {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}

async function handleMessage(msg) {
  const { id, method, params } = msg;
  const isNotification = id === undefined || id === null;

  if (method === "initialize") {
    send({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: params?.protocolVersion || "2025-03-26",
        capabilities: { tools: {} },
        serverInfo: { name: "mrc-board", version: "1.0.0" },
        instructions:
          'Local personal kanban (mrc-board) for this project (.opencode/mrc-board/board.db). Use get_board to discover list/card ids, then create_card / update_card / move_card to work the board. Every card has a stable short ID like C-12 (returned as shortId) — use get_card({ cardId: "C-12" }) to look one up, or pass the short ID anywhere a cardId is accepted. On boards with many cards pass get_board({ limit: 50 }) and page older cards with list_cards({ columnId, offset, limit }) instead of loading everything. The database is read/written directly, so the web app does not need to be running.',
      },
    });
    return;
  }
  if (method === "notifications/initialized" || isNotification) return;
  if (method === "ping") {
    send({ jsonrpc: "2.0", id, result: {} });
    return;
  }
  if (method === "tools/list") {
    send({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
    return;
  }
  if (method === "tools/call") {
    const name = params?.name;
    const handler = HANDLERS[name];
    try {
      if (!handler) throw new Error(`Unknown tool: ${name}`);
      const result = handler(params?.arguments ?? {});
      send({
        jsonrpc: "2.0",
        id,
        result: { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] },
      });
    } catch (err) {
      send({
        jsonrpc: "2.0",
        id,
        result: { isError: true, content: [{ type: "text", text: err?.message || String(err) }] },
      });
    }
    return;
  }
  send({ jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } });
}

let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  let index;
  while ((index = buffer.indexOf("\n")) >= 0) {
    const line = buffer.slice(0, index).trim();
    buffer = buffer.slice(index + 1);
    if (!line) continue;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      continue;
    }
    void handleMessage(message);
  }
});
process.stdin.on("end", () => process.exit(0));
process.on("SIGINT", () => process.exit(0));
