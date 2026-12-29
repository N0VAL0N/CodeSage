import { OVER_THINK_NOTE } from './action-guard';

/**
 * Тексты напоминаний раннера и формулировки шага общего плана.
 *
 * Вынесены из `runner.ts`, чтобы цикл раундов не разрастался: это чистые
 * функции от шага плана и флага «слишком долго рассуждал», их легко проверить
 * без VFS и fetch.
 */

/** Текущий шаг общего плана, который подмешивается к формулировке задачи. */
export interface AgentPlanStepContext {
  /** Идентификатор шага в KV: по нему клиент закрывает шаг после автономного прогона. */
  id?: string;
  seq: number;
  total: number;
  title: string;
  instruction: string;
  /** Микро-план этапа: конкретные действия по порядку. */
  substeps?: string[];
  /** Тип этапа: для debug/refactor текст без реальной правки шаг не закрывает. */
  type?: 'read' | 'debug' | 'refactor';
}

/** Микро-план одной строкой для промпта исполнителя. */
export function formatSubsteps(step: AgentPlanStepContext): string {
  if (!step.substeps || step.substeps.length === 0) return '';
  return step.substeps.map((item, index) => `${index + 1}) ${item}`).join('; ');
}

export function overviewStepLine(step: AgentPlanStepContext): string {
  const micro = formatSubsteps(step);
  return [
    `${step.seq}. ${step.title}: ${step.instruction}`,
    ...(micro ? [`   Микро-план: ${micro}`] : []),
  ].join('\n');
}

export function stepMessage(step: AgentPlanStepContext): string[] {
  const micro = formatSubsteps(step);
  return [
    `Общий план работы, шаг ${step.seq} из ${step.total}: «${step.title}».`,
    step.instruction,
    ...(micro ? [`Микро-план шага: ${micro}.`] : []),
  ];
}

/**
 * Напоминание после «рассказал, но не сделал». Модель видит и шаг, и его
 * микро-план: ей не нужно заново придумывать маршрут, нужно вызвать инструмент.
 */
export function buildActionReminder(
  step: AgentPlanStepContext | undefined,
  overthought: boolean,
): string {
  const head = overthought
    ? `${OVER_THINK_NOTE}: рассуждение превысило лимит без вызова инструмента. Немедленно вызови инструмент для текущего шага.`
    : 'Ты описал план/намерение текстом, но не вызвал ни одного инструмента. Не отвечай текстом о том, что собираешься сделать; план → действие в том же ответе.';
  const micro = step ? formatSubsteps(step) : '';

  return [
    head,
    ...(step ? stepMessage(step) : []),
    ...(micro ? [`Микро-план: ${micro}.`] : []),
    'Сейчас же вызови инструмент (read_file, create_file, append_file, delete_file или верни SEARCH/REPLACE-патч). Не пересказывай общий план.',
  ].join('\n');
}

/** Этап просит изменить код: чтения недостаточно, нужна правка/удаление/проверка. */
export function requiresProductiveAction(step: AgentPlanStepContext | undefined): boolean {
  return step?.type === 'debug' || step?.type === 'refactor';
}

/**
 * Шаг назвал инструмент, которого не было. Модель видит и название, и микро-план:
 * ей не нужно угадывать, что именно «готово», а что нет.
 */
export function buildMissingToolsReminder(
  step: AgentPlanStepContext | undefined,
  missing: readonly string[],
): string {
  const micro = step ? formatSubsteps(step) : '';

  return [
    `Ты не выполнил действие шага: не вызван ${missing.join(', ')}. Файлы, репозиторий и предпросмотр сами не появятся — «готово» без вызова инструмента не принимается.`,
    ...(step ? stepMessage(step) : []),
    ...(micro ? [`Микро-план: ${micro}.`] : []),
    'Сейчас же вызови недостающий инструмент с корректными аргументами и только потом отвечай текстом. Не пересказывай общий план.',
  ].join('\n');
}

/** Честная ошибка, когда модель так и не вызвала инструмент шага. */
export function missingToolsErrorMessage(missing: readonly string[]): string {
  return `Шаг не выполнен: не вызван ${missing.join(', ')}. Повторите запрос — без этого действия результата нет.`;
}

export function buildReadOnlyReminder(step: AgentPlanStepContext | undefined): string {
  const micro = step ? formatSubsteps(step) : '';

  return [
    'Ты прочитал файлы, но ещё ничего не изменил. Не отвечай текстом о том, что собираешься сделать; план → действие в том же ответе.',
    ...(step ? stepMessage(step) : []),
    ...(micro ? [`Микро-план: ${micro}.`] : []),
    'Сейчас же внеси правку: create_file, append_file, delete_file или верни SEARCH/REPLACE-патч для текущего шага. Не пересказывай общий план.',
  ].join('\n');
}

export function buildFailureReminder(step: AgentPlanStepContext | undefined): string {
  const micro = step ? formatSubsteps(step) : '';

  return [
    'Последний вызов инструмента завершился ошибкой. Не отвечай «готово», пока ошибка не исправлена.',
    ...(step ? stepMessage(step) : []),
    ...(micro ? [`Микро-план: ${micro}.`] : []),
    'Повтори действие с корректными аргументами (path/content) или исправь причину ошибки. Не пересказывай общий план.',
  ].join('\n');
}
