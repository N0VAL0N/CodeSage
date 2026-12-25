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

/**
 * Fix-ветка узла: появляется при ошибке шага и возвращает на основную линию
 * после успешного исправления. Живёт отдельно от `nodes`, поэтому `planDigest`
 * и серверный контракт плана не меняются.
 */
export interface PlanBranchNode {
  id: string;
  /** Узел основной линии, который дал ошибку. */
  parentId: string;
  title: string;
  instruction: string;
  files: string[];
  status: PlanNodeStatus;
  /** Куда вернуться на основной линии после успешного fix. */
  returnsTo: string | null;
}

export interface RealtimePlan {
  /** Одна общая цель текущего запроса: шапка канваса, в отпечаток не входит. */
  goal?: string;
  nodes: Record<string, PlanNode>;
  startNodeId: string;
  /** Ветки исправления по id `fix:<nodeId>`; в сериализацию плана входят как есть. */
  branches?: Record<string, PlanBranchNode>;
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
    goal: task,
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
    goal: task,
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
        instruction:
          'Сделай результат одним этапом: проанализируй, внеси все нужные правки и проверь один раз в конце. Не дроби на файлы, коммиты и превью.',
        files,
        status: 'pending',
        onSuccess: PLAN_NODE_IDS.verify,
      },
      [PLAN_NODE_IDS.verify]: {
        id: PLAN_NODE_IDS.verify,
        title: 'Проверка',
        instruction:
          'Проверь результат один раз: сборка, предпросмотр и что именно изменилось. Если проверка не проходит — вернись к исправлению.',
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

/** Идентификатор fix-ветки для узла: стабилен и переживает сериализацию. */
export function fixBranchId(nodeId: string): string {
  return `fix:${nodeId}`;
}

function buildFixBranch(plan: RealtimePlan, node: PlanNode): PlanBranchNode {
  const target = node.onFailure ? plan.nodes[node.onFailure] : undefined;

  return {
    id: fixBranchId(node.id),
    parentId: node.id,
    title: target?.title ?? 'Fix',
    instruction:
      target?.instruction ??
      `Исправь ошибку на шаге «${node.title}» и вернись к основной линии.`,
    files: target?.files ?? node.files,
    status: 'active',
    returnsTo: node.onSuccess ?? null,
  };
}

/**
 * Ошибка шага: основная карточка становится failed, под ней появляется
 * активная fix-ветка. Целевой узел `onFailure` не переоткрываем — ветка живёт
 * отдельно и после успеха возвращает на основную линию.
 */
export function failPlanNode(plan: RealtimePlan, nodeId: string): RealtimePlan {
  const node = plan.nodes[nodeId];
  if (!node) return plan;

  const branch = buildFixBranch(plan, node);
  const failed = markPlanNode(plan, nodeId, 'failed');

  return {
    ...failed,
    branches: { ...(failed.branches ?? {}), [branch.id]: branch },
  };
}

/** Закрывает fix-ветку: успех возвращает родительский шаг в работу. */
export function resolvePlanBranch(
  plan: RealtimePlan,
  branchId: string,
  wasSuccessful: boolean,
): RealtimePlan {
  const parentId = branchId.startsWith('fix:') ? branchId.slice(4) : '';
  const parent = parentId ? plan.nodes[parentId] : undefined;
  const existing = plan.branches?.[branchId] ?? (parent ? buildFixBranch(plan, parent) : undefined);
  if (!existing) return plan;

  const branches = { ...(plan.branches ?? {}) };
  branches[branchId] = { ...existing, status: wasSuccessful ? 'done' : 'failed' };

  let next: RealtimePlan = { ...plan, branches };
  if (wasSuccessful && parent && parent.status === 'failed') {
    next = markPlanNode(next, parent.id, 'active');
  }

  return next;
}

/** Успех узла: закрывает шаг, убирает его fix-ветку и активирует следующий. */
function completePlanNode(plan: RealtimePlan, nodeId: string): RealtimePlan {
  const node = plan.nodes[nodeId];
  if (!node) return plan;

  let next = markPlanNode(plan, nodeId, 'done');
  const branchId = fixBranchId(nodeId);
  if (next.branches && branchId in next.branches) {
    const branches = { ...next.branches };
    delete branches[branchId];
    next = { ...next, branches };
  }

  const nextId = node.onSuccess;
  if (nextId) {
    const nextNode = next.nodes[nextId];
    if (nextNode && nextNode.status !== 'done') {
      next = markPlanNode(next, nextId, 'active');
    }
  }

  return next;
}

/**
 * Завершает текущий узел: успех ведёт по `onSuccess`, ошибка создаёт fix-ветку
 * с возвратом на основную линию. План не «застревает» на упавшем шаге.
 */
export function advancePlan(plan: RealtimePlan, nodeId: string, wasSuccessful: boolean): RealtimePlan {
  if (!plan.nodes[nodeId]) return plan;
  return wasSuccessful ? completePlanNode(plan, nodeId) : failPlanNode(plan, nodeId);
}

export interface PlanTimelineCard {
  id: string;
  kind: 'main' | 'fix';
  /** Узел основной линии, к которому относится карточка (у ветки — родитель). */
  nodeId: string;
  title: string;
  instruction: string;
  files: string[];
  status: PlanNodeStatus;
  /** Только для fix-ветки: id родительской карточки. */
  parentId?: string;
  returnsTo?: string | null;
}

export interface PlanTimeline {
  main: PlanTimelineCard[];
  branches: PlanTimelineCard[];
}

function orderedMainNodes(plan: RealtimePlan): PlanNode[] {
  const seen = new Set<string>();
  const ordered: PlanNode[] = [];
  let current: string | undefined = plan.startNodeId;

  while (current && plan.nodes[current] && !seen.has(current)) {
    seen.add(current);
    ordered.push(plan.nodes[current]);
    current = plan.nodes[current].onSuccess;
  }

  for (const node of Object.values(plan.nodes)) {
    if (seen.has(node.id)) continue;
    seen.add(node.id);
    ordered.push(node);
  }

  return ordered;
}

/**
 * Раскладка плана для горизонтального таймлайна: основная линия в порядке
 * `onSuccess`, под упавшими шагами — их fix-ветки. Если у старого плана ветки
 * нет, она строится на лету, чтобы UI всегда показывал путь исправления.
 */
export function buildPlanTimeline(plan: RealtimePlan): PlanTimeline {
  const nodes = orderedMainNodes(plan);
  const main: PlanTimelineCard[] = nodes.map((node) => ({
    id: node.id,
    kind: 'main',
    nodeId: node.id,
    title: node.title,
    instruction: node.instruction,
    files: [...node.files],
    status: node.status,
  }));

  const branches: PlanTimelineCard[] = Object.values(plan.branches ?? {})
    .filter((branch) => Boolean(plan.nodes[branch.parentId]))
    .map((branch) => ({
      id: branch.id,
      kind: 'fix' as const,
      nodeId: branch.parentId,
      title: branch.title,
      instruction: branch.instruction,
      files: [...branch.files],
      status: branch.status,
      parentId: branch.parentId,
      returnsTo: branch.returnsTo,
    }));

  for (const node of nodes) {
    if (node.status !== 'failed') continue;
    if (branches.some((branch) => branch.parentId === node.id)) continue;
    const synthesized = buildFixBranch(plan, node);
    branches.push({
      id: synthesized.id,
      kind: 'fix',
      nodeId: synthesized.parentId,
      title: synthesized.title,
      instruction: synthesized.instruction,
      files: [...synthesized.files],
      status: synthesized.status,
      parentId: synthesized.parentId,
      returnsTo: synthesized.returnsTo,
    });
  }

  return { main, branches };
}
