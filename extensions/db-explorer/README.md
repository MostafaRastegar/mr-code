# MRCode Database Explorer

Browse, query and edit **PostgreSQL**, **SQLite**, **Redis** and **ClickHouse** databases from a visual workbench inside MRCode or Visual Studio Code.

![MRCode Database Explorer workbench with the database browser and table data](https://raw.githubusercontent.com/MostafaRastegar/mr-code/main/extensions/db-explorer/media/screenshots/database-browser-table.png)

## Screenshots

### Connections and schema tree

![db-explorer Connections sidebar with databases, schemas, tables and columns](https://raw.githubusercontent.com/MostafaRastegar/mr-code/main/extensions/db-explorer/media/screenshots/connections-sidebar.png)

### Workbench database browser and table data

![db-explorer workbench Explorer pane showing databases, schemas and tables next to the editable table data grid](https://raw.githubusercontent.com/MostafaRastegar/mr-code/main/extensions/db-explorer/media/screenshots/database-browser-table.png)

### SQL editor and results

![db-explorer SQL editor with syntax highlighting, schema selectors, and the query results grid](https://raw.githubusercontent.com/MostafaRastegar/mr-code/main/extensions/db-explorer/media/screenshots/sql-query.png)

### ER diagram

![db-explorer interactive entity relationship diagram with tables, columns and foreign-key relations](https://raw.githubusercontent.com/MostafaRastegar/mr-code/main/extensions/db-explorer/media/screenshots/er-diagram.png)

### Dashboard

![db-explorer dashboard with bar, doughnut and line chart widgets backed by SQL queries](https://raw.githubusercontent.com/MostafaRastegar/mr-code/main/extensions/db-explorer/media/screenshots/dashboard.png)

### Redis browser

![db-explorer Redis key browser with SCAN search, TTL controls and a hash value editor](https://raw.githubusercontent.com/MostafaRastegar/mr-code/main/extensions/db-explorer/media/screenshots/redis-browser.png)

## Features

### Connections
- Connection profiles stored in extension state; passwords stored only in the OS keychain via `SecretStorage`
- Connection string parser: `postgres://`, `postgresql://`, `redis://`, `rediss://`, `clickhouse://`, `clickhouses://`, `sqlite:` / `file:` paths
- Test connection before saving, SSL/TLS modes (`disable`, `prefer`, `require`, `verify-full`)
- Optional SSH tunnel per profile (uses the system `ssh` client, `BatchMode`, keys must not need an interactive passphrase prompt)
- Read-only mode per profile — blocks SQL writes, grid edits, imports and Redis write commands

### Schema browser (sidebar)
- Lazy tree per engine:
  - PostgreSQL: databases → schemas → tables/views → columns (type, `PK`, nullable)
  - ClickHouse: databases → tables → columns
  - SQLite: `main` database → tables/views → columns
  - Redis: key browser entry point
- Connect/disconnect, edit, delete, filter and refresh connections
- Clicking a table opens or focuses its data tab; clicking a profile opens the workbench

### Workbench
- One workbench panel per connection with internal tabs: table data, SQL queries, Redis browser/console, ER diagram, dashboard
- **Database browser pane**
  - Toggleable **Explorer** pane in the workbench for SQL connections showing databases → schemas (PostgreSQL) → tables/views, or the `main` database → tables/views for SQLite
  - Lazy-loaded tree with a filter box and refresh button
  - Click a table or view to open its data tab; click the code icon on a table row to open a prefilled `SELECT * FROM … LIMIT 100` query tab
  - The currently open table is highlighted in the tree
- **Table data**
  - Server-side pagination, sorting and multi-condition filters (`contains`, `=`, `≠`, `>`, `≥`, `<`, `≤`, starts/ends with, `IS NULL`, `IS NOT NULL`)
  - Virtualized grid with row estimates and table size
  - Inline editing: double-click a cell, type-aware input (booleans use a select), `NULL` toggle
  - Staged changes with a review dialog before applying; PostgreSQL and SQLite apply all changes in a single transaction
  - Add/delete rows, CSV/JSON import with column mapping and chunked inserts, CSV/JSON/SQL export
  - Tables without a primary key are browsable but row editing is disabled
  - ClickHouse rows are insert-only (ClickHouse has no row-level updates in this editor); use SQL mutations for updates/deletes
- **SQL editor**
  - CodeMirror 6 with SQL syntax highlighting, dialect-aware completion and schema-aware table/column completion
  - Run selection or all statements (`Ctrl/Cmd+Enter`), cancel long-running queries, one result tab per statement
  - Database/schema selectors, query history (last 200), saved queries with folders
  - Result grid with cell inspector, CSV/JSON export and Chart.js visualization (bar, line, pie, doughnut)
- **Redis**
  - `SCAN`-based key browser (never `KEYS`), pattern and type filter, load more with cursor
  - Type-aware editors for string, hash, list, set, sorted set; stream viewer
  - TTL editing and persist; key creation and delete with confirmation
  - Console with formatted replies; blocking and administrative commands are blocked, and read-only mode accepts read commands only
- **ER diagram**
  - Interactive React Flow diagram of tables, columns and foreign-key relations (PostgreSQL, SQLite)
  - ClickHouse shows tables/columns with a note that it has no foreign keys
- **Dashboard**
  - Chart widgets backed by SQL queries that re-run on demand; widgets are persisted per connection

## Getting Started

1. Open the **Database** activity bar view (**Connections**).
2. Click **+** to add a connection. Paste a connection string and press **Parse**, or fill in the fields manually.
3. Press **Test Connection**, then **Save**.
4. Expand the connection in the sidebar, or click its name to open the workbench.
5. Open tables from the sidebar tree or the workbench **Explorer** pane, or use **New Query** to run your own SQL.

## Connection Strings

Examples:

```text
postgres://user:pass@localhost:5432/mydb?sslmode=require
redis://:password@localhost:6379/0
rediss://user:password@redis.example.com:6380/2
clickhouse://default:password@localhost:8123/analytics
sqlite:///home/user/data/app.sqlite
sqlite:relative/path/app.db
```

## Security

- Passwords are stored with the host `SecretStorage` API (OS keyring in MRCode and in VS Code). They are never sent to webviews; the UI only receives a `hasPassword` flag.
- If the OS keyring is unavailable, saving a password fails with an error; connection testing with a typed password still works.
- Webviews are restricted with a nonce-based Content Security Policy and communicate through a typed request/response RPC layer.
- Read-only mode is enforced in the extension host (SQL statement classification, blocked mutations/imports and a whitelist for the Redis console) in addition to native engine protections such as `default_transaction_read_only` (PostgreSQL) and `readonly=1` (ClickHouse).

## Engine Notes

| Engine | Driver | Editing | Cancellation | Notes |
| --- | --- | --- | --- | --- |
| PostgreSQL | `pg` | update / insert / delete in a transaction | `pg_cancel_backend` | Row estimates from `pg_class.reltuples`, size from `pg_total_relation_size` |
| SQLite | `sql.js` (WASM) in a worker thread | update / insert / delete in a transaction | terminates and reopens the worker | Database file is loaded in memory and written back atomically (temp file + rename) after each change; very large files are limited by available memory |
| Redis | `ioredis` | keys and type-specific values | — | `SCAN` based browsing; console blocks `FLUSHALL`, `CONFIG`, `EVAL`, blocking commands and other administrative commands |
| ClickHouse | `@clickhouse/client` over HTTP(S) | insert only | aborts the HTTP request | No transactions; updates/deletes use `ALTER TABLE ... UPDATE/DELETE` mutations in the SQL editor |

## Build & Package

```bash
cd extensions/db-explorer
npm install
npm run typecheck
npm run build
npm run package
# produces mrcode-db-explorer-1.2.0.vsix
```

Install the VSIX in MRCode via **Extensions → Installed → Install from VSIX...**, or in VS Code via **Extensions: Install from VSIX...**.

## Configuration

| Setting | Default | Description |
| --- | --- | --- |
| `dbExplorer.defaultPageSize` | `100` | Rows fetched per page in table data tabs |
| `dbExplorer.maxRows` | `5000` | Maximum rows returned for ad-hoc SQL queries |
| `dbExplorer.confirmDestructive` | `true` | Reserved for confirmation prompts before destructive actions |

## Architecture

- `extensions/db-explorer/src` — extension host code (Node.js). `connection/` stores profiles and secrets and opens SSH tunnels; `drivers/` contains self-contained driver bundles loaded on demand; `session/` manages live sessions and history/saved queries; `router.ts` exposes RPC handlers used by both webviews.
- `extensions/db-explorer/webview/src` — React 19 UIs bundled separately for the sidebar and the workbench. The workbench uses CodeMirror 6, Chart.js, React Flow and `@xyflow/react`.
- `extensions/db-explorer/shared` — types and the connection string parser shared between extension and webviews.

The extension only uses standard VS Code APIs, so the same VSIX runs in MRCode and in Visual Studio Code. Selecting local files (SQLite database, SSH key) uses `window.showOpenDialog`; MRCode's Tauri backend handles that request through `window-show-open-dialog`.

## Known Limitations

- SQLite databases are held in memory; multi-gigabyte files are not recommended.
- SSH tunnels use non-interactive authentication (`BatchMode=yes`); use keys without passphrases or an ssh-agent.
- Redis key listings use a flat `SCAN` list with type filter (no prefix tree); very large collections or strings show a partial preview and editing of truncated strings is disabled. Redis stats show memory usage as text rather than a memory chart.
- ClickHouse row updates/deletes are not supported in the grid.
- The ER diagram is read-only; schema changes are made in the SQL editor.
- `xlsx`/Excel import/export and SQL dump import are not included yet.
- The UI is English-only, and there is no MCP/AI-agent bridge in this version.
