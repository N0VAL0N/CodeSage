import type { CodePatch, ContextPayload } from '../types';
import type { CodeSageEngine } from '../../ide/engine';
import { executeIdeTool } from '../../ide/tools/executor';
import { parseAIResponse } from '../diff/parser';
import { applyPatch } from '../diff/applier';
import {
  COMPACT_TRIGGER,
  buildCompacted,
  compactLocally,
  dedupeFileReads,
  splitForCompaction,
  type AgentMessage,
} from './history';
import { getProfile, isToolAllowed, type ContourId, type ProfilePolicy } from '../profiles';
import { buildSystemMessages } from '../profiles/instruction';
import type { AgentChatResponse } from '../../../types/agent';

/** Патч без указанного файла применяем к точке входа демо-проекта. */
const DEFAULT_PATCH_FILE = 'src/App.tsx';

export interface AppliedPatch {
  filePath: string;
  ok: boolean;
  error?: string;
}

export interface AgentRunResult {
  /** Текст ответа без SEARCH/REPLACE-блоков. */
  text: string;
  /** Что удалось (или не удалось) применить в песочнице. */
  applied: AppliedPatch[];
  /**
   * Разобранные, но ещё не применённые патчи. Интерфейс показывает их
   * диффами с «Применить / Отклонить»; в режиме `apply` список совпадает с `applied`.
   */
  patches: CodePatch[];
}

export interface AgentRunnerOptions {
  engine: CodeSageEngine;
  payload: ContextPayload;
  userMessage: string;
  onChunk: (text: string) => void;
  /** Краткосрочная память: вставляется после системной части, префикс кэша не трогаем. */
  history?: AgentMessage[];
  /** Идентификатор сессии: по нему сервер держит историю и факты в KV между запросами. */
  sessionId?: string;
  /** Контур: определяет промпт, набор инструментов и то, применяются ли патчи сразу. */
  contour?: ContourId;
  /**
   * Что делать с патчами: `apply` — писать в песочницу сразу (поведение по
   * умолчанию), `propose` — вернуть их вызывающему коду, чтобы человек нажал
   * «Применить». В контуре `fileAccess: 'suggest'` патчи всегда предлагаются.
   */
  patchMode?: 'apply' | 'propose';
  /** Ручное ограничение раундов; больше, чем разрешает контур, не бывает. */
  maxRounds?: number;
}

function toMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}


async function requestAgent(
  history: AgentMessage[],
  options: { sessionId?: string; contour?: ContourId },
): Promise<AgentChatResponse> {
  const response = await fetch('/api/agent/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      history,
      ...(options.sessionId ? { sessionId: options.sessionId } : {}),
      // Сервер выбирает по контуру промпт и список инструментов: клиент не решает это сам.
      ...(options.contour ? { contour: options.contour } : {}),
    }),
  });

  const data = (await response.json()) as AgentChatResponse & { error?: string };

  if (!response.ok) {
    throw new Error(data.error ?? `Ошибка сервера (HTTP ${response.status})`);
  }

  return data;
}

/**
 * Подготовка истории к отправке. Порядок принципиален для кэша DeepSeek:
 * префикс (ведущие system-сообщения) не меняется никогда, поэтому сначала
 * дедупликация чтений файлов, и только потом сжатие хвоста.
 */
function prepareHistory(messages: AgentMessage[]): AgentMessage[] {
  const deduped = dedupeFileReads(messages);
  if (deduped.length <= COMPACT_TRIGGER) return [...deduped];
  return compactLocally(deduped);
}

/** Применяет патчи модели к VFS песочницы и рассказывает об этом в лог. */
async function applyPatches(
  engine: CodeSageEngine,
  patches: CodePatch[],
  onChunk: (text: string) => void,
): Promise<AppliedPatch[]> {
  const applied: AppliedPatch[] = [];

  for (const patch of patches) {
    const filePath = patch.filePath ?? DEFAULT_PATCH_FILE;
    const source = engine.readFileSync(filePath);

    if (source === null) {
      const error = `файл ${filePath} не найден в песочнице`;
      applied.push({ filePath, ok: false, error });
      onChunk(`[patch] ${filePath}: ${error}`);
      continue;
    }

    try {
      await engine.writeFile(filePath, applyPatch(source, patch));
      applied.push({ filePath, ok: true });
      onChunk(`[patch] ${filePath}: применён`);
    } catch (error: unknown) {
      applied.push({ filePath, ok: false, error: toMessage(error) });
      onChunk(`[patch] ${filePath}: ${toMessage(error)}`);
    }
  }

  return applied;
}

/**
 * Инструмент выполняем только если он разрешён контуром: список для модели
 * фильтрует сервер, но и здесь перепроверяем — ответ мог прийти из кэша, а
 * клиент мог быть подменён.
 */
async function runTool(
  profile: ProfilePolicy,
  call: { name: string; args: Record<string, unknown> },
  engine: CodeSageEngine,
): Promise<string> {
  if (!isToolAllowed(profile, call.name)) {
    return `Инструмент ${call.name} недоступен в контуре «${profile.title}». Доступны: ${profile.tools.join(', ')}.`;
  }

  return executeIdeTool(call.name, call.args, engine);
}

export async function runAgent({
  engine,
  payload,
  userMessage,
  onChunk,
  history = [],
  sessionId,
  contour,
  patchMode = 'apply',
  maxRounds,
}: AgentRunnerOptions): Promise<AgentRunResult> {
  const profile = getProfile(contour);
  const rounds = maxRounds ?? profile.limits.maxToolRounds;

  let messages: AgentMessage[] = [
    ...buildSystemMessages(payload.cachePrefix, profile),
    ...history,
  ];

  if (userMessage) messages.push({ role: 'user', content: userMessage });

  for (let round = 0; round < rounds; round += 1) {
    messages = prepareHistory(messages);

    const data = await requestAgent(messages, { sessionId, contour: profile.id });

    // Сервер мог сжать старую часть истории своим LLM — подхватываем его факт.
    if (data.compacted) {
      const split = splitForCompaction(messages);
      if (split) messages = buildCompacted(split.head, data.compacted.summary, split.keep);
    }

    if (data.type === 'text') {
      const text = data.content ?? '';
      if (text) onChunk(text);

      const { patches } = parseAIResponse(text);
      if (patches.length === 0) return { text, applied: [], patches: [] };

      // Контур «с преподавателем»: патч — предложение студенту, а не готовое изменение.
      if (profile.fileAccess === 'suggest') {
        onChunk(`[patch] ${profile.title}: правки не применяются автоматически — примените их сами (${patches.length} шт.)`);
        return { text, applied: [], patches };
      }

      // Интерфейс воркспейса сам решает, когда писать патч в файл.
      if (patchMode === 'propose') {
        onChunk(`[patch] предложено правок: ${patches.length} — примените их вручную`);
        return { text, applied: [], patches };
      }

      return { text, applied: await applyPatches(engine, patches, onChunk), patches };
    }

    const toolCalls = data.toolCalls ?? [];
    if (toolCalls.length === 0) return { text: '', applied: [], patches: [] };

    // Модель должна увидеть свой же вызов, иначе второй запрос будет невалидным.
    messages.push({
      role: 'assistant',
      content: null,
      tool_calls: toolCalls.map((call) => ({
        id: call.id,
        type: 'function' as const,
        function: { name: call.name, arguments: JSON.stringify(call.args) },
      })),
    });

    for (const call of toolCalls) {
      const result = await runTool(profile, call, engine);
      onChunk(`[${call.name}] ${result}`);
      messages.push({ role: 'tool', tool_call_id: call.id, content: result });
    }
  }

  throw new Error(`Агент не завершил задачу за ${rounds} шагов`);
}
