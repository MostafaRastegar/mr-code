import * as vscode from 'vscode';
import type { ChartWidget, Engine, HistoryEntry, SavedQuery } from '../../shared/types';

const HISTORY_KEY = 'dbExplorer.history';
const SAVED_KEY = 'dbExplorer.saved';
const DASHBOARD_KEY = 'dbExplorer.dashboards';

function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export class QueryStore {
  constructor(private readonly context: vscode.ExtensionContext) {}

  listHistory(): HistoryEntry[] {
    const entries = this.context.globalState.get<HistoryEntry[]>(HISTORY_KEY, []);
    return Array.isArray(entries) ? entries : [];
  }

  async addHistory(entry: Omit<HistoryEntry, 'id' | 'at'>): Promise<HistoryEntry> {
    const full: HistoryEntry = { ...entry, id: newId('h'), at: Date.now() };
    const entries = [full, ...this.listHistory()].slice(0, 200);
    await this.context.globalState.update(HISTORY_KEY, entries);
    return full;
  }

  async clearHistory(): Promise<void> {
    await this.context.globalState.update(HISTORY_KEY, []);
  }

  listSaved(): SavedQuery[] {
    const entries = this.context.globalState.get<SavedQuery[]>(SAVED_KEY, []);
    return Array.isArray(entries) ? entries : [];
  }

  async saveQuery(input: { id?: string; name: string; sql: string; folder?: string; engine?: Engine }): Promise<SavedQuery> {
    const saved = [...this.listSaved()];
    const existingIndex = input.id ? saved.findIndex((entry) => entry.id === input.id) : -1;
    const entry: SavedQuery = {
      id: input.id || newId('q'),
      name: input.name.trim() || 'Untitled query',
      sql: input.sql,
      folder: input.folder?.trim() || undefined,
      engine: input.engine,
      updatedAt: Date.now(),
    };
    if (existingIndex >= 0) saved[existingIndex] = entry;
    else saved.unshift(entry);
    await this.context.globalState.update(SAVED_KEY, saved);
    return entry;
  }

  async deleteQuery(id: string): Promise<void> {
    const saved = this.listSaved().filter((entry) => entry.id !== id);
    await this.context.globalState.update(SAVED_KEY, saved);
  }

  private dashboards(): Record<string, ChartWidget[]> {
    const value = this.context.globalState.get<Record<string, ChartWidget[]>>(DASHBOARD_KEY, {});
    return value && typeof value === 'object' ? value : {};
  }

  async importQueries(entries: unknown[]): Promise<SavedQuery[]> {
    const saved = [...this.listSaved()];
    for (const raw of entries) {
      if (!raw || typeof raw !== 'object') continue;
      const entry = raw as Partial<SavedQuery>;
      const sql = typeof entry.sql === 'string' ? entry.sql : '';
      if (!sql.trim()) continue;
      const id = typeof entry.id === 'string' && entry.id ? entry.id : newId('q');
      const name = typeof entry.name === 'string' && entry.name.trim() ? entry.name.trim() : 'Imported query';
      const folder = typeof entry.folder === 'string' && entry.folder.trim() ? entry.folder.trim() : undefined;
      const engine = entry.engine === 'postgres' || entry.engine === 'sqlite' || entry.engine === 'redis' || entry.engine === 'clickhouse' ? entry.engine : undefined;
      const updatedAt = typeof entry.updatedAt === 'number' && Number.isFinite(entry.updatedAt) ? entry.updatedAt : Date.now();
      const next: SavedQuery = { id, name, sql, folder, engine, updatedAt };
      const index = saved.findIndex((existing) => existing.id === id);
      if (index >= 0) saved[index] = next;
      else saved.unshift(next);
    }
    await this.context.globalState.update(SAVED_KEY, saved);
    return saved;
  }

  getDashboard(profileId: string): ChartWidget[] {
    const widgets = this.dashboards()[profileId];
    return Array.isArray(widgets) ? widgets : [];
  }

  async saveDashboard(profileId: string, widgets: ChartWidget[]): Promise<void> {
    const all = { ...this.dashboards(), [profileId]: widgets };
    await this.context.globalState.update(DASHBOARD_KEY, all);
  }
}
