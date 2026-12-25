import { invoke, listen } from './tauri';
import { WindowEventName, dispatchWindowEvent } from './contracts/events';


export enum ThemeType {
  Light = 'light',
  Dark = 'dark',
  HighContrast = 'highcontrast',
  HighContrastLight = 'highcontrastlight',
}

export interface TokenColor {
  name?: string;
  scope: string[];
  settings: TokenColorSettings;
}

export interface TokenColorSettings {
  foreground?: string;
  background?: string;
  font_style?: string;
}

export interface ColorTheme {
  id: string;
  label: string;
  owner: string;
  theme_type: ThemeType;
  colors: Record<string, string>;
  token_colors: TokenColor[];
}

export interface IconDefinition {
  icon_path: string;
}

export interface IconTheme {
  id: string;
  label: string;
  owner: string;
  icon_definitions: Record<string, IconDefinition>;
  file_associations: Record<string, string>;
  folder_associations: Record<string, string>;
  file_extensions: Record<string, string>;
  language_ids: Record<string, string>;
}

export interface ProductIconDefinition {
  font_character: string;
  font_color?: string;
}

export interface ProductIconTheme {
  id: string;
  label: string;
  owner: string;
  icon_definitions: Record<string, ProductIconDefinition>;
}

export interface ThemeSettings {
  active_color_theme?: string;
  active_icon_theme?: string;
  active_product_icon_theme?: string;
}

export interface ThemeChangeEvent {
  theme_id: string;
  theme_type: string; // "color", "icon", or "product-icon"
}

/**
 * Theme API manager
 */
export class ThemeManager {
  private onDidChangeThemeCallbacks: Array<(event: ThemeChangeEvent) => void> = [];

  constructor() {}

  /**
   * Initialize theme manager
   */
  async initialize(): Promise<void> {
    // Listen for theme changes
    await listen<ThemeChangeEvent>('theme-changed', (event) => {
      this.notifyThemeChanged(event.payload);
    });

    console.log('[Theme] Initialized');
  }

  // ===== Color Themes =====

  /**
   * Register color theme
   */
  async registerColorTheme(theme: ColorTheme): Promise<string> {
    return await invoke<string>('register_color_theme', { theme });
  }

  /**
   * Unregister color theme
   */
  async unregisterColorTheme(themeId: string): Promise<void> {
    await invoke('unregister_color_theme', { themeId });
  }

  /**
   * Get color theme
   */
  async getColorTheme(themeId: string): Promise<ColorTheme | null> {
    try {
      return await invoke<ColorTheme>('get_color_theme', { themeId });
    } catch {
      return null;
    }
  }

  /**
   * Get all color themes
   */
  async getAllColorThemes(): Promise<ColorTheme[]> {
    return await invoke<ColorTheme[]>('get_all_color_themes');
  }

  /**
   * Get color themes by type
   */
  async getColorThemesByType(themeType: ThemeType): Promise<ColorTheme[]> {
    return await invoke<ColorTheme[]>('get_color_themes_by_type', { themeType });
  }

  /**
   * Set active color theme
   */
  async setActiveColorTheme(themeId: string): Promise<void> {
    await invoke('set_active_color_theme', { themeId });
  }

  /**
   * Get active color theme
   */
  async getActiveColorTheme(): Promise<ColorTheme | null> {
    return await invoke<ColorTheme | null>('get_active_color_theme');
  }

  // ===== Icon Themes =====

  /**
   * Register icon theme
   */
  async registerIconTheme(theme: IconTheme): Promise<string> {
    return await invoke<string>('register_icon_theme', { theme });
  }

  /**
   * Unregister icon theme
   */
  async unregisterIconTheme(themeId: string): Promise<void> {
    await invoke('unregister_icon_theme', { themeId });
  }

  /**
   * Get icon theme
   */
  async getIconTheme(themeId: string): Promise<IconTheme | null> {
    try {
      return await invoke<IconTheme>('get_icon_theme', { themeId });
    } catch {
      return null;
    }
  }

  /**
   * Get all icon themes
   */
  async getAllIconThemes(): Promise<IconTheme[]> {
    return await invoke<IconTheme[]>('get_all_icon_themes');
  }

  /**
   * Set active icon theme
   */
  async setActiveIconTheme(themeId: string): Promise<void> {
    await invoke('set_active_icon_theme', { themeId });
  }

  /**
   * Get active icon theme
   */
  async getActiveIconTheme(): Promise<IconTheme | null> {
    return await invoke<IconTheme | null>('get_active_icon_theme');
  }

  // ===== Product Icon Themes =====

  /**
   * Register product icon theme
   */
  async registerProductIconTheme(theme: ProductIconTheme): Promise<string> {
    return await invoke<string>('register_product_icon_theme', { theme });
  }

  /**
   * Unregister product icon theme
   */
  async unregisterProductIconTheme(themeId: string): Promise<void> {
    await invoke('unregister_product_icon_theme', { themeId });
  }

  /**
   * Get product icon theme
   */
  async getProductIconTheme(themeId: string): Promise<ProductIconTheme | null> {
    try {
      return await invoke<ProductIconTheme>('get_product_icon_theme', { themeId });
    } catch {
      return null;
    }
  }

  /**
   * Get all product icon themes
   */
  async getAllProductIconThemes(): Promise<ProductIconTheme[]> {
    return await invoke<ProductIconTheme[]>('get_all_product_icon_themes');
  }

  /**
   * Set active product icon theme
   */
  async setActiveProductIconTheme(themeId: string): Promise<void> {
    await invoke('set_active_product_icon_theme', { themeId });
  }

  /**
   * Get active product icon theme
   */
  async getActiveProductIconTheme(): Promise<ProductIconTheme | null> {
    return await invoke<ProductIconTheme | null>('get_active_product_icon_theme');
  }

  // ===== Theme Settings =====

  /**
   * Get theme settings
   */
  async getThemeSettings(): Promise<ThemeSettings> {
    return await invoke<ThemeSettings>('get_theme_settings');
  }

  // ===== Event Subscriptions =====

  /**
   * Subscribe to theme changes
   */
  onDidChangeTheme(callback: (event: ThemeChangeEvent) => void): () => void {
    this.onDidChangeThemeCallbacks.push(callback);

    return () => {
      const index = this.onDidChangeThemeCallbacks.indexOf(callback);
      if (index > -1) {
        this.onDidChangeThemeCallbacks.splice(index, 1);
      }
    };
  }

  // ===== Utility Methods =====

  /**
   * Clear theme data for owner
   */
  async clearThemeData(owner: string): Promise<void> {
    await invoke('clear_theme_data', { owner });
  }

  /**
   * Create color theme
   */
  createColorTheme(
    id: string,
    label: string,
    owner: string,
    themeType: ThemeType,
    colors: Record<string, string> = {},
    tokenColors: TokenColor[] = []
  ): ColorTheme {
    return {
      id,
      label,
      owner,
      theme_type: themeType,
      colors,
      token_colors: tokenColors,
    };
  }

  /**
   * Create icon theme
   */
  createIconTheme(
    id: string,
    label: string,
    owner: string,
    iconDefinitions: Record<string, IconDefinition> = {},
    fileAssociations: Record<string, string> = {},
    folderAssociations: Record<string, string> = {},
    fileExtensions: Record<string, string> = {},
    languageIds: Record<string, string> = {}
  ): IconTheme {
    return {
      id,
      label,
      owner,
      icon_definitions: iconDefinitions,
      file_associations: fileAssociations,
      folder_associations: folderAssociations,
      file_extensions: fileExtensions,
      language_ids: languageIds,
    };
  }

  /**
   * Apply color theme to CSS variables
   */
  applyColorThemeToCss(theme: ColorTheme): void {
    const root = document.documentElement;

    // Apply theme colors as CSS variables
    for (const [key, value] of Object.entries(theme.colors)) {
      // Convert key to CSS variable format (e.g., "editor.background" -> "--editor-background")
      const cssVar = `--${key.replace(/\./g, '-')}`;
      root.style.setProperty(cssVar, value);
    }

    // Set theme type as data attribute
    root.setAttribute('data-theme-type', theme.theme_type);

    console.log(`[Theme] Applied color theme: ${theme.label}`);
  }

  /**
   * Notify theme change listeners
   */
  private notifyThemeChanged(event: ThemeChangeEvent): void {
    for (const callback of this.onDidChangeThemeCallbacks) {
      try {
        callback(event);
      } catch (error) {
        console.error('[Theme] Error in theme change callback:', error);
      }
    }
  }
}

// Export singleton instance
export const themeManager = new ThemeManager();

const BUILTIN_THEMES = new Set(['dark', 'light', 'high-contrast']);

const VSCODE_TO_APP_CSS_VARS: Record<string, string[]> = {
  'editor.background': ['--editor-bg', '--color-bg-secondary'],
  'editor.foreground': ['--editor-fg', '--color-text'],
  'editor.selectionBackground': ['--editor-selection', '--color-selection'],
  'editorLineNumber.foreground': ['--editor-line-number'],
  'sideBar.background': ['--sidebar-bg', '--color-bg'],
  'sideBar.foreground': ['--sidebar-fg', '--color-text'],
  'sideBar.border': ['--sidebar-border', '--color-border'],
  'sideBarSectionHeader.background': ['--sidebar-section-bg'],
  'activityBar.background': ['--activity-bar-bg'],
  'activityBar.foreground': ['--activity-bar-fg', '--color-text'],
  'activityBar.inactiveForeground': ['--activity-bar-inactive-fg', '--activity-bar-fg'],
  'activityBar.activeForeground': ['--activity-bar-active-fg', '--activity-bar-fg', '--color-text'],
  'activityBar.border': ['--activity-bar-border', '--color-border'],
  'activityBar.activeBackground': ['--activity-bar-active-bg'],
  'activityBar.activeBorder': ['--activity-bar-active-border'],
  'activityBar.activeFocusBorder': ['--activity-bar-active-border'],
  'activityBar.dropBorder': ['--activity-bar-drop-border'],
  'activityBarBadge.background': ['--activity-bar-badge-bg'],
  'activityBarBadge.foreground': ['--activity-bar-badge-fg'],
  'activityBarTop.background': ['--activity-bar-bg'],
  'activityBarTop.foreground': ['--activity-bar-fg', '--color-text'],
  'activityBarTop.inactiveForeground': ['--activity-bar-inactive-fg', '--activity-bar-fg'],
  'activityBarTop.activeBackground': ['--activity-bar-active-bg'],
  'activityBarTop.activeBorder': ['--activity-bar-active-border'],
  'activityBarTop.dropBorder': ['--activity-bar-drop-border'],
  'statusBar.background': ['--status-bar-bg', '--color-bg-tertiary'],
  'statusBar.foreground': ['--status-bar-fg', '--color-text'],
  'statusBar.border': ['--status-bar-border', '--color-border'],
  'statusBar.inactiveForeground': ['--status-bar-fg'],
  'statusBar.debuggingBackground': ['--status-bar-bg'],
  'statusBar.debuggingForeground': ['--status-bar-fg'],
  'statusBarItem.hoverBackground': ['--status-bar-item-hover'],
  'panel.background': ['--panel-bg', '--color-bg-secondary'],
  'panel.border': ['--panel-border', '--color-border'],
  'titleBar.activeBackground': ['--titlebar-bg', '--color-bg'],
  'titleBar.activeForeground': ['--titlebar-fg', '--color-text-secondary'],
  'titleBar.inactiveBackground': ['--titlebar-bg'],
  'titleBar.inactiveForeground': ['--titlebar-fg'],
  'titleBar.border': ['--titlebar-border', '--color-border'],
  'window.activeBorder': ['--window-active-border'],
  'window.inactiveBorder': ['--window-inactive-border'],
  'editorGroupHeader.tabsBackground': ['--tabs-bg', '--color-bg'],
  'editorGroupHeader.tabsBorder': ['--tabs-border', '--color-border'],
  'tab.activeBackground': ['--tab-active-bg', '--color-bg-secondary'],
  'tab.inactiveBackground': ['--tab-inactive-bg', '--color-bg'],
  'tab.activeForeground': ['--tab-active-fg', '--color-text'],
  'tab.inactiveForeground': ['--tab-inactive-fg', '--color-text-secondary'],
  'tab.activeBorder': ['--tab-active-border'],
  'tab.activeBorderTop': ['--tab-active-border'],
  'tab.border': ['--tab-border', '--color-border'],
  'sash.hoverBorder': ['--sash-hover-border', '--color-accent'],
  'button.background': ['--color-accent'],
  'focusBorder': ['--color-border'],
  'editorGroup.border': ['--editor-group-border', '--color-border'],
  'list.hoverBackground': ['--list-hover-bg', '--color-bg-tertiary'],
  'list.activeSelectionBackground': ['--list-active-bg', '--bg-active'],
  'list.inactiveSelectionBackground': ['--list-inactive-bg', '--bg-active'],
  'list.focusBackground': ['--list-focus-bg', '--bg-active'],
  'terminal.background': ['--terminal-bg'],
  'terminal.foreground': ['--terminal-fg'],
  'terminalCursor.foreground': ['--terminal-cursor'],
  'terminal.selectionBackground': ['--terminal-selection'],
};

const WORKBENCH_CUSTOMIZATION_CSS_VARS: Record<string, string[]> = {
  'editor.background': ['--editor-bg'],
  'editor.foreground': ['--editor-fg'],
  'editor.selectionBackground': ['--editor-selection'],
  'editorLineNumber.foreground': ['--editor-line-number'],
  'sideBar.background': ['--sidebar-bg'],
  'sideBar.foreground': ['--sidebar-fg'],
  'sideBar.border': ['--sidebar-border', '--color-border'],
  'sideBarSectionHeader.background': ['--sidebar-section-bg'],
  'activityBar.background': ['--activity-bar-bg'],
  'activityBar.foreground': ['--activity-bar-fg'],
  'activityBar.inactiveForeground': ['--activity-bar-inactive-fg', '--activity-bar-fg'],
  'activityBar.activeForeground': ['--activity-bar-active-fg', '--activity-bar-fg'],
  'activityBar.border': ['--activity-bar-border', '--color-border'],
  'activityBar.activeBackground': ['--activity-bar-active-bg'],
  'activityBar.activeBorder': ['--activity-bar-active-border'],
  'activityBar.activeFocusBorder': ['--activity-bar-active-border'],
  'activityBar.dropBorder': ['--activity-bar-drop-border'],
  'activityBarBadge.background': ['--activity-bar-badge-bg'],
  'activityBarBadge.foreground': ['--activity-bar-badge-fg'],
  'activityBarTop.background': ['--activity-bar-bg'],
  'activityBarTop.foreground': ['--activity-bar-fg'],
  'activityBarTop.inactiveForeground': ['--activity-bar-inactive-fg', '--activity-bar-fg'],
  'activityBarTop.activeBackground': ['--activity-bar-active-bg'],
  'activityBarTop.activeBorder': ['--activity-bar-active-border'],
  'activityBarTop.dropBorder': ['--activity-bar-drop-border'],
  'statusBar.background': ['--status-bar-bg'],
  'statusBar.foreground': ['--status-bar-fg'],
  'statusBar.border': ['--status-bar-border', '--color-border'],
  'statusBar.inactiveForeground': ['--status-bar-fg'],
  'statusBar.debuggingBackground': ['--status-bar-bg'],
  'statusBar.debuggingForeground': ['--status-bar-fg'],
  'statusBarItem.hoverBackground': ['--status-bar-item-hover'],
  'panel.background': ['--panel-bg'],
  'panel.border': ['--panel-border', '--color-border'],
  'titleBar.activeBackground': ['--titlebar-bg'],
  'titleBar.activeForeground': ['--titlebar-fg'],
  'titleBar.inactiveBackground': ['--titlebar-bg'],
  'titleBar.inactiveForeground': ['--titlebar-fg'],
  'titleBar.border': ['--titlebar-border', '--color-border'],
  'window.activeBorder': ['--window-active-border'],
  'window.inactiveBorder': ['--window-inactive-border'],
  'editorGroupHeader.tabsBackground': ['--tabs-bg'],
  'editorGroupHeader.tabsBorder': ['--tabs-border', '--color-border'],
  'tab.activeBackground': ['--tab-active-bg'],
  'tab.inactiveBackground': ['--tab-inactive-bg'],
  'tab.activeForeground': ['--tab-active-fg'],
  'tab.inactiveForeground': ['--tab-inactive-fg'],
  'tab.activeBorder': ['--tab-active-border'],
  'tab.activeBorderTop': ['--tab-active-border'],
  'tab.border': ['--tab-border', '--color-border'],
  'sash.hoverBorder': ['--sash-hover-border', '--color-accent'],
  'list.hoverBackground': ['--list-hover-bg'],
  'list.activeSelectionBackground': ['--list-active-bg'],
  'list.inactiveSelectionBackground': ['--list-inactive-bg'],
  'list.focusBackground': ['--list-focus-bg'],
  'terminal.background': ['--terminal-bg'],
  'terminal.foreground': ['--terminal-fg'],
  'terminalCursor.foreground': ['--terminal-cursor'],
  'terminal.selectionBackground': ['--terminal-selection'],
  'editorGroup.border': ['--editor-group-border', '--color-border'],
  'focusBorder': ['--color-border'],
  'button.background': ['--color-accent'],
};

let appliedExtensionThemeVars: string[] = [];
let appliedCustomizationVars: string[] = [];

function getThemeTarget(): HTMLElement {
  if (typeof document === 'undefined') {
    return null as unknown as HTMLElement;
  }
  return (document.querySelector('.app') as HTMLElement | null) ?? document.documentElement;
}

export async function applyColorThemeSelection(
  themeId: string,
  colorCustomizations: Record<string, string> = {}
): Promise<void> {
  if (typeof document === 'undefined') return;
  const target = getThemeTarget();
  for (const cssVar of appliedExtensionThemeVars) {
    target.style.removeProperty(cssVar);
  }
  for (const cssVar of appliedCustomizationVars) {
    target.style.removeProperty(cssVar);
  }
  appliedExtensionThemeVars = [];
  appliedCustomizationVars = [];
  target.removeAttribute('data-extension-theme');

  if (BUILTIN_THEMES.has(themeId)) {
    target.removeAttribute('data-theme-type');
  } else {
    const theme = await themeManager.getColorTheme(themeId);
    if (theme) {
      for (const [vscodeKey, cssVars] of Object.entries(VSCODE_TO_APP_CSS_VARS)) {
        const value = theme.colors[vscodeKey];
        if (!value) continue;
        for (const cssVar of cssVars) {
          target.style.setProperty(cssVar, value);
          appliedExtensionThemeVars.push(cssVar);
        }
      }
      target.setAttribute('data-extension-theme', themeId);
      target.setAttribute('data-theme-type', theme.theme_type);
    }
  }

  for (const [vscodeKey, value] of Object.entries(colorCustomizations)) {
    if (typeof value !== 'string' || !value.trim()) continue;
    const cssVars = WORKBENCH_CUSTOMIZATION_CSS_VARS[vscodeKey];
    if (!cssVars) continue;
    for (const cssVar of cssVars) {
      target.style.setProperty(cssVar, value);
      appliedCustomizationVars.push(cssVar);
    }
  }

  dispatchWindowEvent(WindowEventName.themeApplied);
}
