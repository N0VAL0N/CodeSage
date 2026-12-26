/**
 * План сценария, который модель отдаёт один раз.
 *
 * Смысл: модель платит за один короткий JSON, а не за «шаг — ответ — шаг».
 * Разбор нарочно не бросает исключений: битый ответ модели — это данные для
 * интерфейса (`problems`), а не падение воркспейса.
 */

import { MAX_PLAN_STEPS } from './protocol';

export const BROWSER_ACTIONS = ['click', 'type', 'wait', 'assert', 'read', 'open'] as const;
export type BrowserAction = (typeof BROWSER_ACTIONS)[number];

export interface BrowserStep {
  action: BrowserAction;
  /** Номер узла из последнего снимка. */
  ref?: number;
  selector?: string;
  text?: string;
  /** Для `open`: только якорь внутри документа (`#id`). */
  target?: string;
  timeoutMs?: number;
  /** Короткое объяснение шага (1–3 слова) — для человека, модели оно не нужно. */
  why?: string;
}

export interface ParsedPlan {
  steps: BrowserStep[];
  problems: string[];
  /** Модель предложила больше шагов, чем разрешено. */
  truncated: boolean;
}

/** Что можно открыть: только текущий документ. Всё остальное — вне песочницы. */
export function checkOpenTarget(target: string): string | null {
  if (!target) return 'не указан адрес';
  if (!target.startsWith('#')) {
    return 'переходы между документами запрещены: в песочнице один документ, разрешён только «#id»';
  }
  return null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function asRef(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) return undefined;
  return value > 999 ? undefined : value;
}

function asShortText(value: unknown, limit: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.length > limit ? trimmed.slice(0, limit) : trimmed;
}

/** Вытаскиваем JSON из ответа модели: она любит добавлять ```json и пояснения. */
export function extractJson(raw: string): string | null {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) return fenced[1].trim();

  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  return raw.slice(start, end + 1);
}

function validateStep(value: unknown): { step?: BrowserStep; problem?: string } {
  const record = asRecord(value);
  if (!record) return { problem: 'шаг не объект' };

  const action = record.action;
  if (typeof action !== 'string' || !(BROWSER_ACTIONS as readonly string[]).includes(action)) {
    return { problem: `неизвестное действие «${String(action)}»` };
  }

  const step: BrowserStep = { action: action as BrowserAction };
  const ref = asRef(record.ref);
  const selector = asShortText(record.selector, 200);
  const text = asShortText(record.text, 500);
  const why = asShortText(record.why, 60);

  if (ref !== undefined) step.ref = ref;
  if (selector) step.selector = selector;
  if (why) step.why = why;

  switch (step.action) {
    case 'type':
      if (!text) return { problem: 'для type нужен text' };
      if (!ref && !selector) return { problem: 'для type нужен ref или selector' };
      step.text = text;
      break;

    case 'click':
    case 'read':
      if (!ref && !selector) return { problem: `для ${step.action} нужен ref или selector` };
      break;

    case 'assert':
      if (!ref && !selector) return { problem: 'для assert нужен ref или selector' };
      if (text) step.text = text;
      break;

    case 'wait': {
      const timeout = record.timeoutMs;
      if (!ref && !selector && !text) return { problem: 'для wait нужен ref, selector или text' };
      if (text) step.text = text;
      if (typeof timeout === 'number' && Number.isFinite(timeout) && timeout > 0) {
        // Дольше 4 секунд ждать нечего: страница либо перерисовалась, либо сломалась.
        step.timeoutMs = Math.min(Math.round(timeout), 4_000);
      }
      break;
    }

    case 'open': {
      const target = asShortText(record.target, 120) ?? '';
      const reason = checkOpenTarget(target);
      if (reason) return { problem: `open: ${reason}` };
      step.target = target;
      break;
    }
  }

  return { step };
}

/** Разбирает ответ модели в список шагов; всё непонятное уходит в `problems`. */
export function parseBrowserPlan(raw: string): ParsedPlan {
  const json = extractJson(raw);
  if (!json) return { steps: [], problems: ['модель вернула не JSON'], truncated: false };

  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return { steps: [], problems: ['JSON не разобрался'], truncated: false };
  }

  const rawSteps = asRecord(parsed)?.steps;
  if (!Array.isArray(rawSteps)) {
    return { steps: [], problems: ['в плане нет массива steps'], truncated: false };
  }

  const steps: BrowserStep[] = [];
  const problems: string[] = [];

  for (const [index, value] of rawSteps.entries()) {
    const { step, problem } = validateStep(value);
    if (step) steps.push(step);
    else problems.push(`шаг ${index + 1}: ${problem ?? 'не разобрался'}`);
  }

  const truncated = steps.length > MAX_PLAN_STEPS;
  if (truncated) {
    problems.push(`план обрезан до ${MAX_PLAN_STEPS} шагов`);
    steps.length = MAX_PLAN_STEPS;
  }

  return { steps, problems, truncated };
}

/** Человеческая подпись шага: одна строка, без DOM. */
export function describeBrowserStep(step: BrowserStep): string {
  const locator = step.ref ? `[${step.ref}]` : (step.selector ?? `«${step.text ?? '?'}»`);

  switch (step.action) {
    case 'click':
      return `клик ${locator}`;
    case 'type':
      return `ввод «${step.text}» в ${locator}`;
    case 'wait':
      return `ждём ${locator}`;
    case 'assert':
      return `проверка ${locator}${step.text ? ` на «${step.text}»` : ''}`;
    case 'read':
      return `чтение ${locator}`;
    case 'open':
      return `переход ${step.target}`;
  }
}
