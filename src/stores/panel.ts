import { writable } from '../lib/store';

export type PanelId = 'problems' | 'output' | 'debug' | 'terminal' | 'git-history';

export const panelStore = writable<PanelId>('problems');
