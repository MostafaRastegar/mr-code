import { normalizeKeybindingKey } from './keybinding-utils';

export const USER_KEYBINDING_OWNER = '__user__';
export const BUILTIN_KEYBINDING_OWNER = '__builtin__';

export interface UserKeybindingEntry {
  key: string;
  command: string;
  when?: string;
}

export interface KeybindingInfo {
  command: string;
  key: string;
  when?: string;
  platform?: string;
  owner: string;
  args?: unknown;
}

export interface CommandInfoLike {
  id: string;
  label: string;
  category?: string | null;
  owner: string;
  keybinding?: string | null;
  when?: string | null;
}

export interface BindingReference {
  command: string;
  key: string;
  when?: string;
  owner?: string;
}

export interface ReplaceBindingOptions {
  command: string;
  key: string;
  when?: string;
  previous?: BindingReference;
  conflicts?: BindingReference[];
}

function sameWhen(left?: string, right?: string): boolean {
  return (left || '') === (right || '');
}

function sameKey(left: string, right: string, platform: string): boolean {
  return normalizeKeybindingKey(left, platform) === normalizeKeybindingKey(right, platform);
}

function sameNegative(
  entry: UserKeybindingEntry,
  command: string,
  key: string,
  when: string | undefined,
  platform: string
): boolean {
  return (
    entry.command === `-${command}` &&
    sameKey(entry.key, key, platform) &&
    sameWhen(entry.when, when)
  );
}

function appendNegative(
  entries: UserKeybindingEntry[],
  key: string,
  command: string,
  when: string | undefined,
  platform: string
): void {
  if (entries.some((entry) => sameNegative(entry, command, key, when, platform))) {
    return;
  }
  entries.push(when ? { key, command: `-${command}`, when } : { key, command: `-${command}` });
}

export function applyUserKeybindings(
  base: KeybindingInfo[],
  entries: UserKeybindingEntry[],
  platform: string
): KeybindingInfo[] {
  let result = base.map((binding) => ({ ...binding }));
  for (const entry of entries) {
    const normalizedKey = normalizeKeybindingKey(entry.key, platform);
    if (entry.command.startsWith('-')) {
      const targetCommand = entry.command.slice(1);
      result = result.filter(
        (binding) =>
          !(
            binding.command === targetCommand &&
            normalizeKeybindingKey(binding.key, platform) === normalizedKey &&
            (!entry.when || binding.when === entry.when)
          )
      );
      continue;
    }

    let replaced = false;
    result = result.map((binding) => {
      if (
        !replaced &&
        binding.command === entry.command &&
        normalizeKeybindingKey(binding.key, platform) === normalizedKey &&
        sameWhen(binding.when, entry.when)
      ) {
        replaced = true;
        return { ...binding, ...entry, owner: USER_KEYBINDING_OWNER };
      }
      return binding;
    });
    if (!replaced) {
      result.push({ ...entry, owner: USER_KEYBINDING_OWNER });
    }
  }
  return result;
}

export function removeBindingFromUserEntries(
  entries: UserKeybindingEntry[],
  binding: BindingReference,
  platform: string
): UserKeybindingEntry[] {
  if (binding.owner === USER_KEYBINDING_OWNER) {
    return entries.filter(
      (entry) =>
        !(
          !entry.command.startsWith('-') &&
          entry.command === binding.command &&
          sameKey(entry.key, binding.key, platform) &&
          sameWhen(entry.when, binding.when)
        )
    );
  }
  const next = [...entries];
  appendNegative(next, binding.key, binding.command, binding.when, platform);
  return next;
}

export function resetCommandFromUserEntries(
  entries: UserKeybindingEntry[],
  command: string
): UserKeybindingEntry[] {
  return entries.filter((entry) => {
    const entryCommand = entry.command.startsWith('-') ? entry.command.slice(1) : entry.command;
    return entryCommand !== command;
  });
}

export function hasUserEntriesForCommand(
  entries: UserKeybindingEntry[],
  command: string
): boolean {
  return entries.some((entry) => {
    const entryCommand = entry.command.startsWith('-') ? entry.command.slice(1) : entry.command;
    return entryCommand === command;
  });
}

export function replaceBindingInUserEntries(
  entries: UserKeybindingEntry[],
  options: ReplaceBindingOptions,
  platform: string
): UserKeybindingEntry[] {
  let next = [...entries];
  const previous = options.previous;

  if (previous) {
    if (previous.owner === USER_KEYBINDING_OWNER) {
      next = next.filter(
        (entry) =>
          !(
            !entry.command.startsWith('-') &&
            entry.command === previous.command &&
            sameKey(entry.key, previous.key, platform) &&
            sameWhen(entry.when, previous.when)
          )
      );
    } else if (
      !sameKey(previous.key, options.key, platform) ||
      !sameWhen(previous.when, options.when)
    ) {
      appendNegative(next, previous.key, previous.command, previous.when, platform);
    }
  }

  for (const conflict of options.conflicts ?? []) {
    if (conflict.command === options.command) {
      continue;
    }
    if (conflict.owner === USER_KEYBINDING_OWNER) {
      next = next.filter(
        (entry) =>
          !!entry.command.startsWith('-') ||
          !(
            entry.command === conflict.command &&
            sameKey(entry.key, conflict.key, platform) &&
            sameWhen(entry.when, conflict.when)
          )
      );
    }
    appendNegative(next, conflict.key, conflict.command, conflict.when, platform);
  }

  next = next.filter(
    (entry) =>
      !(
        !entry.command.startsWith('-') &&
        entry.command === options.command &&
        sameKey(entry.key, options.key, platform) &&
        sameWhen(entry.when, options.when)
      )
  );
  next.push(
    options.when
      ? { key: options.key, command: options.command, when: options.when }
      : { key: options.key, command: options.command }
  );
  return next;
}

export function filterCommandsByQuery<T extends CommandInfoLike>(
  commands: T[],
  bindingsByCommand: Map<string, KeybindingInfo[]>,
  query: string
): T[] {
  const terms = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((term) => term.length > 0);
  if (terms.length === 0) return commands;

  return commands.filter((command) => {
    const bindings = bindingsByCommand.get(command.id) ?? [];
    const haystack = [
      command.label,
      command.id,
      command.category ?? '',
      ...bindings.flatMap((binding) => [
        binding.key,
        binding.when ?? '',
        binding.owner === USER_KEYBINDING_OWNER
          ? 'user'
          : binding.owner === BUILTIN_KEYBINDING_OWNER
            ? 'default'
            : `extension ${binding.owner}`,
      ]),
    ]
      .join(' ')
      .toLowerCase();
    return terms.every((term) => haystack.includes(term));
  });
}
