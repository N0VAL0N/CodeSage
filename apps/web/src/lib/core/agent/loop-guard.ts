/**
 * Детекторы петель агента — нативная реализация идей pi-loop-police.
 *
 * Модуль чистый: проверяет уже накопленный текст/историю и возвращает вид
 * петли. Решение «оборвать поток / заблокировать вызов / дать recovery» остаётся
 * за вызывающим кодом (`llm/client.ts` и `runner.ts`), чтобы правила были
 * тестируемыми без сети и React.
 */

export type LoopKind =
  | 'thinking_loop'
  | 'semantic_loop'
  | 'output_loop'
  | 'stagnation'
  | 'tool_call_loop'
  | 'file_read_ceiling'
  | 're_derived_reasoning';

/** Сколько символов в конце thinking должны повториться, чтобы это была петля. */
export const LOOP_THINKING_SUFFIX_CHARS = 80;
/** То же для видимого ответа: абзац длиннее — уже не случайное совпадение. */
export const LOOP_OUTPUT_SUFFIX_CHARS = 100;
/** Один и тот же абзац столько раз подряд — semantic loop. */
const LOOP_SEMANTIC_REPEATS = 3;
/** Минимальная длина абзаца для semantic loop (короткие «ок» не считаем). */
const LOOP_SEMANTIC_MIN_CHARS = 40;
/** Окно «застоя» по ходам. */
export const LOOP_STAGNATION_TURNS = 4;
/** Похожесть thinking по Jaccard, начиная с которой ход считается застоем. */
const LOOP_STAGNATION_SIMILARITY = 0.85;
/** Как часто проверять стрим (в символах). */
export const LOOP_STREAM_CHECK_INTERVAL = 50;
/** Сколько раз можно прочитать один файл за запуск (после сброса кэша чтений). */
export const MAX_FILE_READS_PER_PATH = 20;
/**
 * Сколько раз подряд повтор уже прочитанного фрагмента остаётся подсказкой.
 * Первый повтор — «актуальное содержимое выше», дальше это уже петля чтения:
 * модель обязана перейти к другому фрагменту или к действию.
 */
export const MAX_REPEAT_READ_ROUNDS = 2;
/** Сколько recovery-сообщений даём до честной остановки шага. */
export const MAX_LOOP_RECOVERIES = 2;

function recentWindow(text: string, minChars: number): { tail: string; before: string } | null {
  if (text.length < minChars * 2) return null;
  const tail = text.slice(-minChars);
  const scanStart = Math.max(0, text.length - minChars - minChars * 4);
  return { tail, before: text.slice(scanStart, text.length - minChars) };
}

/** Конец текста повторяет недавний фрагмент (не обязательно вплотную). */
export function hasRepeatedSuffix(text: string, minChars: number): boolean {
  const window = recentWindow(text, minChars);
  if (!window) return false;
  return window.before.includes(window.tail);
}

/** Один абзац/строка повторяется несколько раз подряд. */
export function hasRepeatedParagraph(text: string, repeats = LOOP_SEMANTIC_REPEATS): boolean {
  const chunks = text
    .split(/\n+/)
    .map((chunk) => chunk.trim())
    .filter((chunk) => chunk.length >= LOOP_SEMANTIC_MIN_CHARS);
  if (chunks.length < repeats) return false;

  const counts = new Map<string, number>();
  for (const chunk of chunks) {
    const next = (counts.get(chunk) ?? 0) + 1;
    if (next >= repeats) return true;
    counts.set(chunk, next);
  }
  return false;
}

export function detectThinkingLoop(reasoning: string): LoopKind | null {
  if (!reasoning) return null;
  if (hasRepeatedParagraph(reasoning)) return 'semantic_loop';
  if (hasRepeatedSuffix(reasoning, LOOP_THINKING_SUFFIX_CHARS)) return 'thinking_loop';
  return null;
}

export function detectOutputLoop(content: string): LoopKind | null {
  if (!content) return null;
  if (hasRepeatedSuffix(content, LOOP_OUTPUT_SUFFIX_CHARS)) return 'output_loop';
  return null;
}

/** Первая сработавшая проверка стрима: thinking важнее видимого текста. */
export function detectStreamLoop(reasoning: string, content: string): LoopKind | null {
  return detectThinkingLoop(reasoning) ?? detectOutputLoop(content);
}

function tokens(text: string): Set<string> {
  const matches = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return new Set(matches);
}

/** Похожесть двух текстов по Jaccard на множествах слов. */
export function similarity(left: string, right: string): number {
  const a = tokens(left);
  const b = tokens(right);
  if (a.size === 0 || b.size === 0) return 0;

  let intersection = 0;
  for (const token of a) {
    if (b.has(token)) intersection += 1;
  }
  return intersection / (a.size + b.size - intersection);
}

/**
 * Thinking последних ходов почти не меняется. Сравниваем соседние ходы и
 * требуем среднюю похожесть не ниже порога — одна случайная фраза не должна
 * останавливать работу.
 */
export function detectStagnation(
  reasonings: readonly string[],
  turns: number = LOOP_STAGNATION_TURNS,
  threshold: number = LOOP_STAGNATION_SIMILARITY,
): boolean {
  const recent = reasonings
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(-Math.max(2, turns));
  if (recent.length < 2) return false;

  let total = 0;
  for (let index = 1; index < recent.length; index += 1) {
    total += similarity(recent[index - 1], recent[index]);
  }
  return total / (recent.length - 1) >= threshold;
}

/** Модель после срабатывания детектора заново выводит ту же мысль. */
export function isReDerivedReasoning(
  previousReasoning: string,
  currentReasoning: string,
  threshold: number = LOOP_STAGNATION_SIMILARITY,
): boolean {
  if (!previousReasoning.trim() || !currentReasoning.trim()) return false;
  return similarity(previousReasoning, currentReasoning) >= threshold;
}

function stableValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableValue);
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, item]) => [key, stableValue(item)]),
    );
  }
  return value;
}

/** FNV-1a: короткий стабильный отпечаток вызова для поиска повторов. */
export function hashText(text: string): string {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export interface ToolCallSignatureInput {
  name: string;
  args: Record<string, unknown>;
}

/** Отпечаток последовательности вызовов: имя + нормализованные аргументы. */
export function toolCallSignature(calls: readonly ToolCallSignatureInput[]): string {
  const parts = calls.map((call) => {
    let args = '{}';
    try {
      args = JSON.stringify(stableValue(call.args));
    } catch {
      args = '{}';
    }
    return `${call.name}:${args}`;
  });
  return hashText(parts.join('|'));
}

const LOOP_MESSAGES: Record<LoopKind, string> = {
  thinking_loop:
    'Ты повторяешь одну и ту же мысль. Останови рассуждение и сделай следующий конкретный шаг: вызови инструмент или верни патч.',
  semantic_loop:
    'Один и тот же абзац повторяется несколько раз. Не пересказывай его снова — сделай следующий конкретный шаг инструментом.',
  output_loop:
    'Ответ зациклился на одном фрагменте. Прекрати повтор и напиши короткий итог или переходи к действию.',
  stagnation:
    'Рассуждение последних ходов почти не меняется. Ты повторяешься: сделай шаг вперёд — прочитай другой файл, внеси правку или заверши шаг.',
  tool_call_loop:
    'Ты повторяешь одинаковую последовательность вызовов. Остановись: используй уже полученный результат или выбери другой инструмент/файл. ' +
    'Если файл пришёл обрезанным — не повторяй cat: продолжение бери через read_file с offset и limit, а нужную строку ищи через search_code.',
  file_read_ceiling:
    'Ты прочитал один файл слишком много раз. Не читай его снова — используй уже полученный результат и переходи к правке или проверке.',
  re_derived_reasoning:
    'Ты снова выводишь ту же мысль после остановки. Сделай действие, а не повторяй рассуждение.',
};

export function loopRecoveryMessage(kind: LoopKind): string {
  return LOOP_MESSAGES[kind];
}

/** Событие для UI/отчёта: `loop_detected` для петель, `stagnation` для застоя. */
export function loopEventName(kind: LoopKind): 'loop_detected' | 'stagnation' {
  return kind === 'stagnation' || kind === 're_derived_reasoning' ? 'stagnation' : 'loop_detected';
}
