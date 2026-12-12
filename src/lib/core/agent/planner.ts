import type { PreflightResult } from './preflight';

/**
 * План работы агента как данные.
 *
 * План — не текст в чате, а граф узлов: у каждого узла есть свои файлы, своя
 * инструкция и свои переходы. Из этого получается три вещи, которых не даёт
 * «просто ответ модели»: интерфейс рисует прогресс, следующий шаг выбирается по
 * результату предыдущего, а отказ на любом шаге не теряет уже сделанное.
 *
 * Сейчас узлы собираются детерминированно из предполётной проверки: это честный
 * каркас без вызова модели (он стоит денег и появится вместе с канвасом плана,
 * когда пользователь сможет план подтвердить). Пока `userTask` попадает в
 * инструкции как текст задачи, поэтому план всегда соответствует запросу.
 */

export type PlanNodeStatus = 'pending' | 'active' | 'done' | 'failed';

export interface PlanNode {
  id: string;
  title: string;
  /** Что именно сделать на шаге: уходит в промпт исполнителя. */
  instruction: string;
  /** Файлы шага: из них собирается контекст, они же подсвечиваются в UI. */
  files: string[];
  status: PlanNodeStatus;
  /** Куда идти при успехе и при неудаче. Нет перехода — план закончен. */
  onSuccess?: string;
  onFailure?: string;
}

export interface RealtimePlan {
  nodes: Record<string, PlanNode>;
  startNodeId: string;
}

export const PLAN_NODE_IDS = {
  research: 'research',
  fix: 'fix',
  verify: 'verify',
} as const;

/** Уникальные пути без пустых строк: ошибки и «тяжёлые» файлы могут пересекаться. */
function uniquePaths(paths: readonly string[]): string[] {
  return [...new Set(paths.filter((path) => path.trim().length > 0))];
}

export async function generateRealtimePlan(
  userTask: string,
  preflight: PreflightResult,
): Promise<RealtimePlan> {
  const task = userTask.trim() || 'разобраться в проекте';
  const errorPaths = uniquePaths(preflight.errors.map((error) => error.path));
  const heaviest = uniquePaths(preflight.stats.heaviestFiles);

  const errorText = preflight.hasErrors
    ? preflight.errors.map((error) => `${error.path}: ${error.message}`).join('\n')
    : 'Ошибок статического разбора нет.';
  const heavyText = heaviest.length > 0 ? heaviest.join(', ') : 'проект пуст';

  return {
    nodes: {
      [PLAN_NODE_IDS.research]: {
        id: PLAN_NODE_IDS.research,
        title: 'Исследование',
        instruction: `Задача: ${task}. Изучи проект. Найденные ошибки:\n${errorText}\nТяжёлые файлы: ${heavyText}. Найди причину, а не симптом.`,
        files: uniquePaths([...errorPaths, ...heaviest]),
        status: 'pending',
        onSuccess: PLAN_NODE_IDS.fix,
      },
      [PLAN_NODE_IDS.fix]: {
        id: PLAN_NODE_IDS.fix,
        title: 'Исправление',
        instruction: preflight.hasErrors
          ? 'Исправь найденные ошибки минимальным патчем: по одной причине за шаг.'
          : `Ошибок нет — предложи улучшения по задаче «${task}», не меняя поведение без нужды.`,
        files: errorPaths,
        status: 'pending',
        onSuccess: PLAN_NODE_IDS.verify,
      },
      [PLAN_NODE_IDS.verify]: {
        id: PLAN_NODE_IDS.verify,
        title: 'Проверка',
        instruction:
          'Проверь результат: сборка, предпросмотр и что именно изменилось. Если проверка не проходит — вернись к исправлению.',
        files: heaviest,
        status: 'pending',
        onFailure: PLAN_NODE_IDS.fix,
      },
    },
    startNodeId: PLAN_NODE_IDS.research,
  };
}

/** Следующий узел по результату текущего шага. `null` — план закончен. */
export function getNextStep(
  plan: RealtimePlan,
  currentId: string,
  wasSuccessful: boolean,
): string | null {
  const node = plan.nodes[currentId];
  if (!node) return null;
  return wasSuccessful ? (node.onSuccess ?? null) : (node.onFailure ?? null);
}
