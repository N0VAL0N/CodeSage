/**
 * Анти-чит classroom — сигналы, а не приговор.
 *
 * Сервер не может доказать, что студент списал: он видит только время и
 * события копирования/вставки в браузере. Поэтому итог — `suspicious` с
 * причинами, которые преподаватель проверяет вручную. Никаких блокировок
 * сдачи по этим данным нет: ложное срабатывание не должно стоить оценки.
 */

export interface AntiCheatInput {
  startedAt: number;
  finishedAt: number;
  pasteCount: number;
  pasteChars: number;
  copyCount: number;
}

export interface AntiCheatSummary {
  startedAt: string;
  elapsedMs: number;
  pasteCount: number;
  pasteChars: number;
  copyCount: number;
  suspicious: boolean;
  reasons: string[];
}

export const FAST_SUBMIT_MS = 60_000;
export const LARGE_PASTE_CHARS = 200;
export const MANY_PASTES = 3;
export const MANY_COPIES = 5;

function asCount(value: number, max: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.min(Math.round(value), max);
}

export function buildAntiCheatSummary(input: AntiCheatInput): AntiCheatSummary {
  const finishedAt = Number.isFinite(input.finishedAt) ? input.finishedAt : Date.now();
  const startedAt = Number.isFinite(input.startedAt) ? input.startedAt : finishedAt;
  const elapsedMs = Math.max(0, finishedAt - startedAt);

  const pasteCount = asCount(input.pasteCount, 1_000);
  const pasteChars = asCount(input.pasteChars, 10_000_000);
  const copyCount = asCount(input.copyCount, 1_000);

  const reasons: string[] = [];

  if (elapsedMs < FAST_SUBMIT_MS) {
    reasons.push(`работа сдана за ${Math.max(1, Math.round(elapsedMs / 1000))} с`);
  }

  if (pasteChars >= LARGE_PASTE_CHARS) {
    reasons.push(`вставлено ${pasteChars} символов`);
  }

  if (pasteCount >= MANY_PASTES) {
    reasons.push(`вставок: ${pasteCount}`);
  }

  if (copyCount >= MANY_COPIES) {
    reasons.push(`копирований: ${copyCount}`);
  }

  return {
    startedAt: new Date(startedAt).toISOString(),
    elapsedMs,
    pasteCount,
    pasteChars,
    copyCount,
    suspicious: reasons.length > 0,
    reasons,
  };
}
