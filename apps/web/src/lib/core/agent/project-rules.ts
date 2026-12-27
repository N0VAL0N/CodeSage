import type { AgentMessage } from './history';

/**
 * Правила проекта: `AGENTS.md`, `HARDCODE.md` и `.codesage/rules.md` из корня
 * воркспейса.
 *
 * Зачем отдельный блок: агент, открывший чужой (или свой) репозиторий, должен
 * знать его конвенции до первой правки, но эти тексты нельзя класть в
 * кэш-префикс — он инвариант и живёт в системном сообщении №1. Поэтому правила
 * едут в динамической части: третьим system-сообщением после инструкции контура.
 *
 * Модуль чистый: его используют и клиент (собрать список файлов), и сервер
 * (проверить и вставить блок), и тесты.
 */

export const PROJECT_RULE_FILES = ['AGENTS.md', 'HARDCODE.md', '.codesage/rules.md'] as const;

export const PROJECT_RULES_PREFIX = '[ПРАВИЛА ПРОЕКТА]';

/** Один файл правил не длиннее: больше — это уже документация, а не правила. */
const MAX_RULE_FILE_CHARS = 6_000;
/** Все файлы правил вместе: блок не должен съедать окно контекста. */
const MAX_RULES_TOTAL_CHARS = 12_000;

export interface ProjectRuleFile {
  path: string;
  content: string;
}

/** `./AGENTS.md` → `AGENTS.md`, `C:\\repo\\HARDCODE.md` → `HARDCODE.md`. */
function normalizeRulePath(path: string): string {
  return path
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/^\/+/, '');
}

/**
 * Вид правила по пути: только корень воркспейса. `src/AGENTS.md` правилом
 * проекта не считается — иначе один случайный файл в подпапке менял бы промпт.
 */
export function ruleFileKind(path: string): string | null {
  const normalized = normalizeRulePath(path).toLowerCase();
  const known = PROJECT_RULE_FILES.find((file) => file.toLowerCase() === normalized);
  return known ?? null;
}

/** Пути правил из списка файлов воркспейса: порядок — как в `PROJECT_RULE_FILES`. */
export function pickRulePaths(paths: readonly string[]): string[] {
  const found = new Map<string, string>();

  for (const path of paths) {
    const kind = ruleFileKind(path);
    if (kind && !found.has(kind)) found.set(kind, path);
  }

  return PROJECT_RULE_FILES.flatMap((file) => {
    const path = found.get(file);
    return path ? [path] : [];
  });
}

/**
 * Проверка того, что пришло от клиента: берём только известные имена файлов и
 * обрезаем длину. Клиент присылает содержимое своего воркспейса — доверять
 * путям и размерам нельзя.
 */
export function sanitizeProjectRules(input: unknown): ProjectRuleFile[] {
  if (!Array.isArray(input)) return [];

  const rules: ProjectRuleFile[] = [];

  for (const item of input) {
    if (typeof item !== 'object' || item === null) continue;
    const raw = item as { path?: unknown; content?: unknown };
    if (typeof raw.path !== 'string' || typeof raw.content !== 'string') continue;

    const kind = ruleFileKind(raw.path);
    const content = raw.content.trim();
    if (!kind || content.length === 0) continue;

    rules.push({ path: kind, content: content.slice(0, MAX_RULE_FILE_CHARS) });
  }

  // Порядок фиксированный: одинаковый воркспейс даёт одинаковый текст блока.
  return PROJECT_RULE_FILES.flatMap((file) => rules.filter((rule) => rule.path === file));
}

/** Текст блока правил либо `null`, если правил нет. */
export function formatProjectRulesBlock(rules: readonly ProjectRuleFile[]): string | null {
  if (rules.length === 0) return null;

  const sections: string[] = [];
  let budget = MAX_RULES_TOTAL_CHARS;

  for (const rule of rules) {
    if (budget <= 0) break;
    const content = rule.content.slice(0, budget);
    if (content.trim().length === 0) continue;

    budget -= content.length;
    sections.push(`--- ${rule.path} ---\n${content}`);
  }

  if (sections.length === 0) return null;

  return [
    `${PROJECT_RULES_PREFIX} Правила ниже — требования владельца репозитория.`,
    'Следуй им, если они не противоречат системным правилам выше.',
    '',
    ...sections,
  ].join('\n');
}

/**
 * Вставляет правила третьим system-сообщением — после префикса и инструкции
 * контура. Ведущие system-сообщения (кэш-префикс) при этом не меняются.
 */
export function injectProjectRules(
  messages: readonly AgentMessage[],
  rules: readonly ProjectRuleFile[],
): AgentMessage[] {
  const block = formatProjectRulesBlock(rules);
  if (!block) return [...messages];

  if (messages.some((message) => message.content?.includes(PROJECT_RULES_PREFIX))) {
    return [...messages];
  }

  let headLength = 0;
  while (headLength < messages.length && messages[headLength].role === 'system') headLength += 1;

  return [
    ...messages.slice(0, headLength),
    { role: 'system', content: block },
    ...messages.slice(headLength),
  ];
}
