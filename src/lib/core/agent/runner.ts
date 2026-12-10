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
import type { AgentChatResponse } from '../../../types/agent';

/** Сколько раз можно сходить в модель, выполняя инструменты, прежде чем сдаться. */
const MAX_TOOL_ROUNDS = 4;

/** Патч без указанного файла применяем к точке входа демо-проекта. */
const DEFAULT_PATCH_FILE = 'src/App.tsx';

const SYSTEM_INSTRUCTION = `Ты — инженер, который меняет код проекта в Web-IDE.
Инструменты: read_file, create_file, run_terminal_command, start_preview, git_init, git_commit, git_status, git_log.

Правила:
1. Не знаешь точного содержимого файла — сначала read_file. Нужно несколько файлов — запроси их все ОДНИМ ответом (несколько tool_calls сразу), не растягивай на раунды.
2. Файла ещё нет — используй create_file (всё, кроме конфигов, кладём в src/).
3. Файл уже есть — верни патч и укажи файл строкой прямо перед блоком:
src/App.tsx
\`\`\`tsx
<<<<<<< SEARCH
точный старый код из файла
=======
новый код
>>>>>>> REPLACE
\`\`\`
4. В одном ответе можно вернуть несколько патчей — для разных файлов и для одного файла, но SEARCH должен совпадать с файлом байт-в-байт, включая отступы.
5. После правок вызывай start_preview и убедись, что сборка проходит.
6. Закончил шаг — git_commit с осмысленным сообщением. Что уже закоммичено, подскажет git_status (дешевле, чем перечитывать файлы).
7. Не выдумывай файлы, которых нет в скелете проекта. Прочитанное не повторяй: актуальна только последняя версия файла.`;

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
  maxRounds?: number;
}

function toMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}


async function requestAgent(
  history: AgentMessage[],
  sessionId?: string,
): Promise<AgentChatResponse> {
  const response = await fetch('/api/agent/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ history, ...(sessionId ? { sessionId } : {}) }),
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

export async function runAgent({
  engine,
  payload,
  userMessage,
  onChunk,
  history = [],
  sessionId,
  maxRounds = MAX_TOOL_ROUNDS,
}: AgentRunnerOptions): Promise<AgentRunResult> {
  let messages: AgentMessage[] = [
    { role: 'system', content: payload.cachePrefix },
    { role: 'system', content: SYSTEM_INSTRUCTION },
    ...history,
  ];

  if (userMessage) messages.push({ role: 'user', content: userMessage });

  for (let round = 0; round < maxRounds; round += 1) {
    messages = prepareHistory(messages);

    const data = await requestAgent(messages, sessionId);

    // Сервер мог сжать старую часть истории своим LLM — подхватываем его факт.
    if (data.compacted) {
      const split = splitForCompaction(messages);
      if (split) messages = buildCompacted(split.head, data.compacted.summary, split.keep);
    }

    if (data.type === 'text') {
      const text = data.content ?? '';
      if (text) onChunk(text);

      const { patches } = parseAIResponse(text);
      if (patches.length === 0) return { text, applied: [] };

      return { text, applied: await applyPatches(engine, patches, onChunk) };
    }

    const toolCalls = data.toolCalls ?? [];
    if (toolCalls.length === 0) return { text: '', applied: [] };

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
      const result = await executeIdeTool(call.name, call.args, engine);
      onChunk(`[${call.name}] ${result}`);
      messages.push({ role: 'tool', tool_call_id: call.id, content: result });
    }
  }

  throw new Error(`Агент не завершил задачу за ${maxRounds} шагов`);
}
