/**
 * Исполнение плана в песочнице.
 *
 * Здесь нет ни одного обращения к модели: шаги гоняет harness, а наружу отдаётся
 * сжатый журнал (`log`) — именно его увидит модель на финальном шаге. Поэтому
 * стоимость сценария не зависит от глубины DOM и числа кликов.
 *
 * Номера `[N]` стабильны: их выдаёт счётчик внутри документа, а не позиция в
 * снимке. После действия снимок тихо обновляется (`refresh`) — он нумерует
 * узлы, которых раньше не было, и стоит ноль токенов.
 */

import { describeBrowserStep, type BrowserStep } from './plan';
import {
  STEP_MAX_CHARS,
  STEP_TIMEOUT_MS,
  type BridgeAction,
  type BridgeArgs,
  type BridgeReply,
} from './protocol';

export interface StepOutcome {
  index: number;
  label: string;
  ok: boolean;
  detail: string;
}

export type SendToPreview = (action: BridgeAction, args?: BridgeArgs) => Promise<BridgeReply>;

export interface BrowserRunResult {
  ok: boolean;
  outcomes: StepOutcome[];
  /** Сжатый журнал для модели: одна строка на шаг. */
  log: string[];
  /** Индекс упавшего шага (0-based) или null. */
  stoppedAt: number | null;
}

export interface BrowserRunOptions {
  refresh?: () => Promise<void>;
  onStep?: (outcome: StepOutcome) => void;
  /** Предел ожидания одного шага; мост отвечает быстрее, это страховка от зависания. */
  stepTimeoutMs?: number;
}

const MUTATING: readonly BridgeAction[] = ['click', 'type', 'open', 'wait'];

function clip(text: string, limit: number = STEP_MAX_CHARS): string {
  const oneLine = text.replace(/\s+/g, ' ').trim();
  return oneLine.length > limit ? `${oneLine.slice(0, limit - 1)}…` : oneLine;
}

function argsFor(step: BrowserStep): BridgeArgs {
  const args: BridgeArgs = {};
  if (step.ref) args.ref = step.ref;
  if (step.selector) args.selector = step.selector;
  if (step.text) args.text = step.text;
  if (step.target) args.target = step.target;
  if (step.timeoutMs) args.timeoutMs = step.timeoutMs;
  return args;
}

function detailOf(step: BrowserStep, reply: BridgeReply): string {
  if (!reply.ok) return reply.error ?? 'ошибка';

  const value = typeof reply.result === 'string' ? reply.result : '';
  if (!value) return 'ок';
  return step.action === 'assert' ? `ок: ${value}` : value;
}

/** Мост и сам умеет таймаут, но зависший промис шага не должен вешать прогон. */
async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;

  const guard = new Promise<T>((_, reject) => {
    timer = setTimeout(() => reject(new Error('шаг не ответил вовремя')), ms);
  });

  try {
    return await Promise.race([promise, guard]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function runBrowserPlan(
  steps: readonly BrowserStep[],
  send: SendToPreview,
  options: BrowserRunOptions = {},
): Promise<BrowserRunResult> {
  const timeoutMs = options.stepTimeoutMs ?? STEP_TIMEOUT_MS + 500;
  const outcomes: StepOutcome[] = [];
  const log: string[] = [];

  for (const [index, step] of steps.entries()) {
    const label = describeBrowserStep(step);
    let ok = false;
    let detail = 'ошибка';

    try {
      const reply = await withTimeout(send(step.action, argsFor(step)), timeoutMs);
      ok = reply.ok;
      detail = detailOf(step, reply);
    } catch (error: unknown) {
      ok = false;
      detail = error instanceof Error ? error.message : String(error);
    }

    const outcome: StepOutcome = { index, label, ok, detail: clip(detail) };
    outcomes.push(outcome);
    log.push(`${index + 1}. ${label} → ${ok ? 'ок' : 'сбой'}: ${clip(detail, STEP_MAX_CHARS - label.length - 20)}`);
    options.onStep?.(outcome);

    if (!ok) return { ok: false, outcomes, log, stoppedAt: index };

    if (MUTATING.includes(step.action) && options.refresh) {
      // Тихо: свежие ссылки нужны следующему шагу, модели этот снимок не нужен.
      await options.refresh();
    }
  }

  return { ok: true, outcomes, log, stoppedAt: null };
}
