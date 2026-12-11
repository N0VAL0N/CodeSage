/**
 * HTTP-обвязка сценарного прогона.
 *
 * Только два запроса на сценарий: план и отчёт. Между ними платных вызовов нет.
 * Ключ и промпты живут на сервере, поэтому в бандл не попадают.
 */

import { describeBrowserStep, type BrowserStep, type ParsedPlan } from '@/lib/ide/browser/plan';

interface BrowserErrorBody {
  error?: string;
}

async function postJson<T>(body: Record<string, unknown>): Promise<T> {
  const response = await fetch('/api/agent/browser', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  const data = (await response.json()) as T & BrowserErrorBody;

  if (!response.ok) {
    throw new Error(data.error ?? `Ошибка сервера (HTTP ${response.status})`);
  }

  return data;
}

/** План по снимку DOM: один вызов модели, ответ уже провалидирован сервером. */
export async function requestBrowserPlan(task: string, snapshot: string): Promise<ParsedPlan> {
  const data = await postJson<{ plan: ParsedPlan }>({ mode: 'plan', task, snapshot });
  return data.plan;
}

/** Отчёт по журналу шагов: второй и последний вызов модели на сценарий. */
export async function requestBrowserReport(
  task: string,
  steps: readonly BrowserStep[],
  log: readonly string[],
): Promise<string> {
  const plan = steps.map((step, index) => `${index + 1}. ${describeBrowserStep(step)}`).join('\n');
  const data = await postJson<{ report: string }>({ mode: 'report', task, plan, log: [...log] });
  return data.report;
}
