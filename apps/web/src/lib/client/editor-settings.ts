/**
 * Настройки редактора кода (localStorage, ключ `editor-settings`).
 *
 * Хранятся отдельно от настроек агента: редактор — личная привычка, а
 * автономность — разрешения. Как и остальные клиентские сторы, отдают
 * одинаковый серверный снимок, чтобы гидратация не прыгала.
 */

export type EditorThemeMode = 'auto' | 'light' | 'dark';

export interface EditorSettings {
  /** Размер шрифта в px. */
  fontSize: number;
  /** Ширина таба; пробелы, не табы. */
  tabSize: number;
  wordWrap: boolean;
  minimap: boolean;
  /** Автосохранение снимка в localStorage; Ctrl+S всё равно работает. */
  autoSave: boolean;
  /** Тема Monaco: следовать теме интерфейса или зафиксировать. */
  theme: EditorThemeMode;
}

export const EDITOR_SETTINGS_STORAGE_KEY = 'editor-settings';

export const EDITOR_FONT_SIZE_LIMITS = { min: 10, max: 24 } as const;
export const EDITOR_TAB_SIZE_LIMITS = { min: 2, max: 8 } as const;

export const DEFAULT_EDITOR_SETTINGS: EditorSettings = {
  fontSize: 13,
  tabSize: 2,
  wordWrap: true,
  minimap: true,
  autoSave: true,
  theme: 'auto',
};

type EditorSettingsPatch = Partial<EditorSettings>;

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const number = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.round(number)));
}

function asBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function asTheme(value: unknown, fallback: EditorThemeMode): EditorThemeMode {
  return value === 'auto' || value === 'light' || value === 'dark' ? value : fallback;
}

export function normalizeEditorSettings(input: EditorSettingsPatch | null | undefined): EditorSettings {
  return {
    fontSize: clampInt(
      input?.fontSize,
      DEFAULT_EDITOR_SETTINGS.fontSize,
      EDITOR_FONT_SIZE_LIMITS.min,
      EDITOR_FONT_SIZE_LIMITS.max,
    ),
    tabSize: clampInt(
      input?.tabSize,
      DEFAULT_EDITOR_SETTINGS.tabSize,
      EDITOR_TAB_SIZE_LIMITS.min,
      EDITOR_TAB_SIZE_LIMITS.max,
    ),
    wordWrap: asBoolean(input?.wordWrap, DEFAULT_EDITOR_SETTINGS.wordWrap),
    minimap: asBoolean(input?.minimap, DEFAULT_EDITOR_SETTINGS.minimap),
    autoSave: asBoolean(input?.autoSave, DEFAULT_EDITOR_SETTINGS.autoSave),
    theme: asTheme(input?.theme, DEFAULT_EDITOR_SETTINGS.theme),
  };
}

export function parseEditorSettings(raw: string | null | undefined): EditorSettings {
  if (!raw) return DEFAULT_EDITOR_SETTINGS;

  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return DEFAULT_EDITOR_SETTINGS;
    }
    return normalizeEditorSettings(parsed as EditorSettingsPatch);
  } catch {
    return DEFAULT_EDITOR_SETTINGS;
  }
}

const listeners = new Set<() => void>();
let cached: EditorSettings | undefined;

function readStorage(): EditorSettings {
  if (typeof window === 'undefined') return DEFAULT_EDITOR_SETTINGS;

  try {
    return parseEditorSettings(window.localStorage.getItem(EDITOR_SETTINGS_STORAGE_KEY));
  } catch {
    return DEFAULT_EDITOR_SETTINGS;
  }
}

export function getEditorSettingsSnapshot(): EditorSettings {
  if (typeof window === 'undefined') return DEFAULT_EDITOR_SETTINGS;
  cached ??= readStorage();
  return cached;
}

export function getServerEditorSettingsSnapshot(): EditorSettings {
  return DEFAULT_EDITOR_SETTINGS;
}

export function subscribeEditorSettings(listener: () => void): () => void {
  listeners.add(listener);

  if (typeof window === 'undefined') {
    return () => {
      listeners.delete(listener);
    };
  }

  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== EDITOR_SETTINGS_STORAGE_KEY) return;
    cached = undefined;
    listener();
  };

  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

export function saveEditorSettings(patch: EditorSettingsPatch): EditorSettings {
  const next = normalizeEditorSettings({ ...getEditorSettingsSnapshot(), ...patch });
  cached = next;

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(EDITOR_SETTINGS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Приватный режим: настройки проживут до перезагрузки.
    }
  }

  for (const listener of listeners) listener();
  return next;
}
