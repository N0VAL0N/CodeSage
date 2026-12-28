/**
 * Настройки автономности агента.
 *
 * Хранятся на устройстве (localStorage, ключ `agent-settings`), как тема и режим
 * воркспейса. Правки по умолчанию применяются сразу — это даёт живое изменение
 * кода, как в Cline/Cursor; команды и остальные изменяющие инструменты требуют
 * подтверждения, пока пользователь явно не разрешит их в /settings.
 */

export interface AgentSettings {
  /** Применять SEARCH/REPLACE-патчи сразу, по мере потока, без кнопки «Применить». */
  autoApproveEdits: boolean;
  /** Выполнять `run_terminal_command` без подтверждения. */
  autoApproveCommands: boolean;
  /** Создавать/удалять файлы, собирать предпросмотр и делать git-коммиты без подтверждения. */
  autoApproveTools: boolean;
  /**
   * Автономный режим: агент сам идёт по всем шагам общего плана за один запуск,
   * дробит шаги на под-шаги и просит несколько tool_calls за ответ. Работает
   * только в контуре разработки; в `learn_with_teacher` и заданиях игнорируется.
   */
  autonomous: boolean;
}

export const AGENT_SETTINGS_STORAGE_KEY = "agent-settings";

export const DEFAULT_AGENT_SETTINGS: AgentSettings = {
  autoApproveEdits: true,
  autoApproveCommands: false,
  autoApproveTools: false,
  autonomous: false,
};

type AgentSettingsPatch = Partial<AgentSettings>;

function asBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

/** Терпимый разбор: битый JSON или неверные типы дают значения по умолчанию. */
export function parseAgentSettings(raw: string | null | undefined): AgentSettings {
  if (!raw) return DEFAULT_AGENT_SETTINGS;

  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return DEFAULT_AGENT_SETTINGS;
    }
    const input = parsed as Record<string, unknown>;
    return normalizeAgentSettings({
      autoApproveEdits: input.autoApproveEdits as boolean | undefined,
      autoApproveCommands: input.autoApproveCommands as boolean | undefined,
      autoApproveTools: input.autoApproveTools as boolean | undefined,
      autonomous: input.autonomous as boolean | undefined,
    });
  } catch {
    return DEFAULT_AGENT_SETTINGS;
  }
}

export function normalizeAgentSettings(input: AgentSettingsPatch | null | undefined): AgentSettings {
  return {
    autoApproveEdits: asBoolean(input?.autoApproveEdits, DEFAULT_AGENT_SETTINGS.autoApproveEdits),
    autoApproveCommands: asBoolean(
      input?.autoApproveCommands,
      DEFAULT_AGENT_SETTINGS.autoApproveCommands,
    ),
    autoApproveTools: asBoolean(input?.autoApproveTools, DEFAULT_AGENT_SETTINGS.autoApproveTools),
    autonomous: asBoolean(input?.autonomous, DEFAULT_AGENT_SETTINGS.autonomous),
  };
}

const listeners = new Set<() => void>();

let cached: AgentSettings | undefined;

function readStorage(): AgentSettings {
  if (typeof window === "undefined") return DEFAULT_AGENT_SETTINGS;

  try {
    return parseAgentSettings(window.localStorage.getItem(AGENT_SETTINGS_STORAGE_KEY));
  } catch {
    return DEFAULT_AGENT_SETTINGS;
  }
}

export function getAgentSettingsSnapshot(): AgentSettings {
  if (typeof window === "undefined") return DEFAULT_AGENT_SETTINGS;
  cached ??= readStorage();
  return cached;
}

export function getServerAgentSettingsSnapshot(): AgentSettings {
  return DEFAULT_AGENT_SETTINGS;
}

export function subscribeAgentSettings(listener: () => void): () => void {
  listeners.add(listener);

  if (typeof window === "undefined") {
    return () => {
      listeners.delete(listener);
    };
  }

  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== AGENT_SETTINGS_STORAGE_KEY) return;
    cached = undefined;
    listener();
  };

  window.addEventListener("storage", onStorage);

  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function saveAgentSettings(patch: AgentSettingsPatch): AgentSettings {
  const next = normalizeAgentSettings({ ...getAgentSettingsSnapshot(), ...patch });
  cached = next;

  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(AGENT_SETTINGS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Приватный режим: настройки проживут до перезагрузки.
    }
  }

  for (const listener of listeners) listener();
  return next;
}

/** Read-only инструменты безопасны: подтверждение им не нужно никогда. */
const SAFE_TOOLS: ReadonlySet<string> = new Set([
  "read_file",
  "search_code",
  "find_symbol",
  "get_dependency_graph",
  "get_call_graph",
  "get_impact_analysis",
  "git_status",
  "git_log",
  "browser_snapshot",
  "github_check_build",
]);

/**
 * Публикация в GitHub спрашивает подтверждение всегда: это внешнее действие, а
 * не правка песочницы. `autoApproveTools` его не включает — только автономный
 * режим, где подтверждения отключены целиком.
 */
const PUBLISH_TOOLS: ReadonlySet<string> = new Set([
  "github_create_repo",
  "github_push",
  "github_enable_pages",
  "github_set_secret",
]);

/** Какие вызовы требуют подтверждения пользователя при текущих настройках. */
export function requiresToolApproval(toolName: string, settings: AgentSettings): boolean {
  if (SAFE_TOOLS.has(toolName)) return false;
  if (PUBLISH_TOOLS.has(toolName)) return true;
  if (toolName === "run_terminal_command") return !settings.autoApproveCommands;
  if (
    toolName === "create_file" ||
    toolName === "delete_file" ||
    toolName === "start_preview" ||
    toolName === "git_init" ||
    toolName === "git_commit"
  ) {
    return !settings.autoApproveTools;
  }
  return false;
}
