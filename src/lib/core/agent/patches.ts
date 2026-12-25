import type { CodePatch } from '../types';
import type { CodeSageEngine } from '../../ide/engine';
import type { ToolScope } from '../../ide/tools/executor';
import { checkAssignmentFileAccess } from '../../classes/assignment-logic';
import { applyPatch } from '../diff/applier';
import { patchKey } from '../diff/stream';
import { notifyTool, type AgentToolEvent } from './tool-events';

/** Патч без указанного файла применяем к точке входа демо-проекта. */
export const DEFAULT_PATCH_FILE = 'src/App.tsx';

export interface AppliedPatch {
  filePath: string;
  ok: boolean;
  error?: string;
}

/**
 * Событие по конкретному патчу: пришло из потока или из итогового разбора.
 * `applied: true` — патч уже записан в песочницу (живое изменение кода).
 */
export interface AgentPatchEvent {
  patch: CodePatch;
  filePath: string;
  applied: boolean;
  ok: boolean;
  error?: string;
}

export interface LivePatchApplication {
  patch: CodePatch;
  outcome: AppliedPatch;
}

function toMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Применяет один патч к VFS песочницы и рассказывает об этом в лог. */
export async function applyOnePatch(
  engine: CodeSageEngine,
  patch: CodePatch,
  onChunk: (text: string) => void,
  onTool?: (event: AgentToolEvent) => void,
  scope?: ToolScope,
): Promise<AppliedPatch> {
  const filePath = patch.filePath ?? DEFAULT_PATCH_FILE;

  // Режим задания: патч вне файлов задания не применяем и говорим почему.
  if (scope) {
    const verdict = checkAssignmentFileAccess(filePath, scope, 'write');
    if (!verdict.ok) {
      notifyTool({ kind: 'patch', name: filePath, detail: verdict.error }, onTool, onChunk);
      return { filePath, ok: false, error: verdict.error };
    }
  }

  const source = engine.readFileSync(filePath);

  if (source === null) {
    const error = `файл ${filePath} не найден в песочнице`;
    notifyTool({ kind: 'patch', name: filePath, detail: error }, onTool, onChunk);
    return { filePath, ok: false, error };
  }

  try {
    await engine.writeFile(filePath, applyPatch(source, patch));
    notifyTool({ kind: 'patch', name: filePath, detail: 'применён' }, onTool, onChunk);
    return { filePath, ok: true };
  } catch (error: unknown) {
    const message = toMessage(error);
    notifyTool({ kind: 'patch', name: filePath, detail: message }, onTool, onChunk);
    return { filePath, ok: false, error: message };
  }
}

/** Применяет патчи модели к VFS песочницы и рассказывает об этом в лог. */
export async function applyPatches(
  engine: CodeSageEngine,
  patches: CodePatch[],
  onChunk: (text: string) => void,
  onTool?: (event: AgentToolEvent) => void,
  scope?: ToolScope,
  onPatch?: (event: AgentPatchEvent) => void,
): Promise<AppliedPatch[]> {
  const applied: AppliedPatch[] = [];

  for (const patch of patches) {
    const outcome = await applyOnePatch(engine, patch, onChunk, onTool, scope);
    onPatch?.({
      patch,
      filePath: outcome.filePath,
      applied: true,
      ok: outcome.ok,
      ...(outcome.error ? { error: outcome.error } : {}),
    });
    applied.push(outcome);
  }

  return applied;
}

/** Сопоставляет потоковые патчи с итоговым разбором текста (по одному на блок). */
export function consumeLivePatches(
  patches: readonly CodePatch[],
  live: readonly LivePatchApplication[],
): { remaining: CodePatch[]; matched: AppliedPatch[]; unmatched: LivePatchApplication[] } {
  const queues = new Map<string, LivePatchApplication[]>();
  for (const item of live) {
    const key = patchKey(item.patch, DEFAULT_PATCH_FILE);
    const queue = queues.get(key);
    if (queue) queue.push(item);
    else queues.set(key, [item]);
  }

  const remaining: CodePatch[] = [];
  const matched: AppliedPatch[] = [];

  for (const patch of patches) {
    const queue = queues.get(patchKey(patch, DEFAULT_PATCH_FILE));
    const entry = queue?.shift();
    if (entry) matched.push(entry.outcome);
    else remaining.push(patch);
  }

  const unmatched: LivePatchApplication[] = [];
  for (const queue of queues.values()) unmatched.push(...queue);

  return { remaining, matched, unmatched };
}
