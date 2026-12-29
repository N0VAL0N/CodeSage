import type { AgentPlanStepContext } from './reminders';

/**
 * Проверка «шаг правда выполнен».
 *
 * Планировщик пишет микро-план инструментами («github_create_repo»,
 * «github_push», «start_preview»), а исполнитель иногда закрывал шаг текстом
 * «готово», не вызвав ни одного из них: пользователь получал отчёт о
 * репозитории, которого нет. Здесь — детерминированная проверка без LLM: шаг
 * можно закрыть, только когда названные в нём инструменты реально отработали.
 *
 * Модуль чистый: только строки и множества, поэтому его проверяют обычные тесты.
 */

/**
 * Инструменты, которые шаг плана может назвать требованием.
 *
 * Намеренно без `github_set_secret` и `browser_snapshot`: значение секрета
 * может дать только пользователь, а снимок DOM — диагностика, а не результат.
 * Требование по ним превращало бы честный вопрос «пришли BOT_TOKEN» в
 * «шаг не выполнен».
 */
export const REQUIRED_STEP_TOOLS: readonly string[] = [
  'create_file',
  'append_file',
  'delete_file',
  'git_init',
  'git_commit',
  'start_preview',
  'github_create_repo',
  'github_push',
  'github_enable_pages',
  'github_check_build',
];

/** Правка файла: патч SEARCH/REPLACE даёт тот же результат, что create_file. */
export const FILE_MUTATION_TOOLS: ReadonlySet<string> = new Set([
  'create_file',
  'append_file',
  'delete_file',
]);

/**
 * Инструменты, которые меняют внешний мир (GitHub, инициализация git), но не
 * файлы песочницы: без явной отметки шаг «выложи проект» закрывался бы текстом.
 */
export const EXTERNAL_ACTION_TOOLS: ReadonlySet<string> = new Set([
  'git_init',
  'github_create_repo',
  'github_push',
  'github_enable_pages',
  'github_set_secret',
]);

/** Инструменты, после которых шаг можно считать продуктивным (не только чтение). */
export const PRODUCTIVE_STEP_TOOLS: ReadonlySet<string> = new Set([
  ...FILE_MUTATION_TOOLS,
  'git_commit',
  'start_preview',
  ...EXTERNAL_ACTION_TOOLS,
]);

function stepText(step: AgentPlanStepContext): string {
  return [step.title, step.instruction, ...(step.substeps ?? [])].join('\n');
}

/**
 * Инструменты, названные в шаге. Ищем только точные имена из реестра
 * (snake_case): обычные слова «прочитай» и «создай» требованием не считаются —
 * иначе каждый шаг требовал бы вызова и ломал честные прогоны.
 */
export function requiredToolsForStep(step: AgentPlanStepContext | undefined): string[] {
  if (!step) return [];
  const text = stepText(step);

  return REQUIRED_STEP_TOOLS.filter((name) => new RegExp(`\\b${name}\\b`).test(text));
}

export interface MissingStepToolsOptions {
  /** В этом шаге уже была правка файла патчем — она закрывает требование про файлы. */
  filePatched?: boolean;
}

/** Чего шаг ещё не сделал: названные инструменты без успешного вызова. */
export function missingStepTools(
  step: AgentPlanStepContext | undefined,
  succeeded: ReadonlySet<string>,
  options: MissingStepToolsOptions = {},
): string[] {
  return requiredToolsForStep(step).filter((name) => {
    if (succeeded.has(name)) return false;
    if (options.filePatched && FILE_MUTATION_TOOLS.has(name)) return false;
    return true;
  });
}

/** Шаг требует изменения проекта или публикации, а не только чтения файлов. */
export function stepNeedsProductiveWork(step: AgentPlanStepContext | undefined): boolean {
  if (!step) return false;
  if (step.type === 'debug' || step.type === 'refactor') return true;
  return requiredToolsForStep(step).some((name) => PRODUCTIVE_STEP_TOOLS.has(name));
}
