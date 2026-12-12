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

export interface WorkPlanInput {
  task: string;
  /** Файлы, которые стоит изучить: активный файл и «тяжёлые» файлы проекта. */
  files?: readonly string[];
}

/**
 * План работы агента без ESLint и без модели.
 *
 * Нужен, чтобы показать пользователю «что будет сделано» в браузере: полётная
 * проверка на сервере опирается на ESLint, а он в клиентский бандл не тянется.
 * Три узла — исследование, исправление, проверка — совпадают с реальным
 * прогоном агента, поэтому статусы обновляются из событий инструментов.
 */
export function buildWorkPlan(input: WorkPlanInput): RealtimePlan {
  const task = input.task.trim() || 'разобраться в проекте';
  const files = uniquePaths(input.files ?? []);
  const fileText = files.length > 0 ? files.join(', ') : 'файлы проекта';

  return {
    nodes: {
      [PLAN_NODE_IDS.research]: {
        id: PLAN_NODE_IDS.research,
        title: 'Исследование',
        instruction: `Задача: ${task}. Прочитай нужные файлы и найди причину, а не симптом. Начни с: ${fileText}.`,
        files,
        status: 'active',
        onSuccess: PLAN_NODE_IDS.fix,
      },
      [PLAN_NODE_IDS.fix]: {
        id: PLAN_NODE_IDS.fix,
        title: 'Исправление',
        instruction: 'Предложи минимальный патч: одна причина — один шаг. Правки применяет человек.',
        files,
        status: 'pending',
        onSuccess: PLAN_NODE_IDS.verify,
      },
      [PLAN_NODE_IDS.verify]: {
        id: PLAN_NODE_IDS.verify,
        title: 'Проверка',
        instruction: 'Примени правки, собери предпросмотр и проверь, что изменилось ровно то, что нужно.',
        files,
        status: 'pending',
        onFailure: PLAN_NODE_IDS.fix,
      },
    },
    startNodeId: PLAN_NODE_IDS.research,
  };
}

/**
 * Отпечаток плана (FNV-1a, 8 hex-символов).
 *
 * План меняется на каждом выполненном шаге. Гонять его целиком в запросах —
 * токены, поэтому на сервер уходит только отпечаток: он короткий, стабильный
 * для одинакового плана и не попадает в промпт.
 */
export function planDigest(plan: RealtimePlan): string {
  const text = JSON.stringify({
    start: plan.startNodeId,
    nodes: Object.values(plan.nodes).map((node) => [node.id, node.status, node.title]),
  });

  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }

  return hash.toString(16).padStart(8, '0');
}

export interface WorkPlanProgress {
  done: number;
  total: number;
  /** Активный узел или последний незакрытый. */
  current: PlanNode | null;
}

export function planProgressOf(plan: RealtimePlan): WorkPlanProgress {
  const nodes = Object.values(plan.nodes);
  const done = nodes.filter((node) => node.status === 'done').length;
  const current =
    nodes.find((node) => node.status === 'active') ??
    nodes.find((node) => node.status === 'pending') ??
    null;

  return { done, total: nodes.length, current };
}

/** Иммутабельно меняет статус узла: React видит новый объект и перерисовывает канвас. */
export function markPlanNode(
  plan: RealtimePlan,
  nodeId: string,
  status: PlanNodeStatus,
): RealtimePlan {
  const node = plan.nodes[nodeId];
  if (!node) return plan;

  return { ...plan, nodes: { ...plan.nodes, [nodeId]: { ...node, status } } };
}

/**
 * Завершает текущий узел и активирует следующий по переходу. Отказ ведёт по
 * `onFailure` (у проверки — назад к исправлению), поэтому план не «застревает».
 */
export function advancePlan(plan: RealtimePlan, nodeId: string, wasSuccessful: boolean): RealtimePlan {
  const node = plan.nodes[nodeId];
  if (!node) return plan;

  const nextId = getNextStep(plan, nodeId, wasSuccessful);
  let next = markPlanNode(plan, nodeId, wasSuccessful ? 'done' : 'failed');

  if (nextId) {
    const nextNode = next.nodes[nextId];
    if (nextNode && nextNode.status === 'pending') {
      next = markPlanNode(next, nextId, 'active');
    }
  }

  return next;
}
