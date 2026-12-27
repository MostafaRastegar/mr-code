const HEX_COLOR_RE = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const FUNCTIONAL_COLOR_RE =
  /^(?:rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch|color)\(\s*[^)]+\)$/i;
const NAMED_COLORS = new Set([
  'aliceblue',
  'amber',
  'aqua',
  'black',
  'blue',
  'brown',
  'cyan',
  'emerald',
  'fuchsia',
  'gold',
  'gray',
  'green',
  'grey',
  'indigo',
  'lime',
  'magenta',
  'maroon',
  'navy',
  'olive',
  'orange',
  'pink',
  'purple',
  'red',
  'rose',
  'silver',
  'sky',
  'slate',
  'teal',
  'violet',
  'white',
  'yellow',
  'zinc',
]);

export type AgentThemeMode = 'dark' | 'light';

export interface AgentColorSource {
  id?: string;
  hidden?: boolean;
  color?: string;
}

const OPENCODE_CATEGORICAL_COLORS: Record<AgentThemeMode, readonly string[]> = {
  dark: ['#7699fe', '#a383e2', '#9ee77a', '#ecb081', '#ef6c6c'],
  light: ['#6e7380', '#74707c', '#6d7e6d', '#7d7670', '#7e6d6d'],
};

const OPENCODE_THEME_TOKEN_INDEX: Record<string, number> = {
  primary: 0,
  secondary: 1,
  accent: 0,
  success: 2,
  warning: 3,
  error: 4,
  info: 0,
};

export function resolveAgentColor(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 64) return null;
  if (typeof CSS !== 'undefined' && typeof CSS.supports === 'function') {
    return CSS.supports('color', trimmed) ? trimmed : null;
  }
  if (HEX_COLOR_RE.test(trimmed) || FUNCTIONAL_COLOR_RE.test(trimmed)) return trimmed;
  return NAMED_COLORS.has(trimmed.toLowerCase()) ? trimmed : null;
}

function resolveOpenCodeDeclaredColor(
  value: unknown,
  mode: AgentThemeMode
): string | null {
  if (typeof value === 'string') {
    const token = value.trim().toLowerCase();
    const index = OPENCODE_THEME_TOKEN_INDEX[token];
    if (index !== undefined) {
      return OPENCODE_CATEGORICAL_COLORS[mode][index];
    }
  }
  return resolveAgentColor(value);
}

export function resolveAgentAccent(
  agentId: string,
  agents: readonly AgentColorSource[],
  mode: AgentThemeMode = 'dark'
): string {
  const visible = agents.filter((agent) => !agent.hidden);
  const activeAgent = visible.find((agent) => agent.id === agentId);
  const declared = resolveOpenCodeDeclaredColor(activeAgent?.color, mode);
  if (declared) return declared;
  const palette = OPENCODE_CATEGORICAL_COLORS[mode];
  const index = visible.findIndex((agent) => agent.id === agentId);
  return palette[(index < 0 ? 0 : index) % palette.length];
}
