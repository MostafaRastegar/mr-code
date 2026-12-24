import { derived, writable } from '../lib/store';

export interface OutputChannelState {
  id: string;
  lines: string[];
  visible: boolean;
}

type OutputChannelMap = Record<string, OutputChannelState>;

const channelsStore = writable<OutputChannelMap>({});

export const outputChannels = channelsStore;
export const activeOutputChannel = writable<string | null>(null);
export const outputChannelReveal = writable<{ channel: string; token: number } | null>(null);

export const outputChannelList = derived(outputChannels, (channels) =>
  Object.values(channels).sort((a, b) => a.id.localeCompare(b.id))
);

export function registerOutputChannel(id: string): void {
  channelsStore.update((map) => {
    if (map[id]) return map;
    return { ...map, [id]: { id, lines: [], visible: false } };
  });
}

export function appendOutputChannel(id: string, value: string): void {
  channelsStore.update((map) => {
    const entry = map[id] ?? { id, lines: [], visible: false };
    const lines = [...entry.lines, ...value.split(/\r?\n/)];
    if (lines.length > 2000) lines.splice(0, lines.length - 2000);
    return { ...map, [id]: { ...entry, lines } };
  });
}

export function clearOutputChannel(id: string): void {
  channelsStore.update((map) => {
    if (!map[id]) return map;
    return { ...map, [id]: { ...map[id], lines: [] } };
  });
}

export function disposeOutputChannel(id: string): void {
  channelsStore.update((map) => {
    if (!map[id]) return map;
    const next = { ...map };
    delete next[id];
    return next;
  });
}

export function setOutputChannelVisibility(id: string, visible: boolean): void {
  channelsStore.update((map) => {
    const entry = map[id] ?? { id, lines: [], visible: false };
    return { ...map, [id]: { ...entry, visible } };
  });
}
