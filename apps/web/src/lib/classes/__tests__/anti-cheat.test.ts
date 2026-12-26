import { describe, expect, it } from 'vitest';

import { buildAntiCheatSummary, FAST_SUBMIT_MS, LARGE_PASTE_CHARS } from '../anti-cheat';

const STARTED = Date.parse('2026-12-12T10:00:00.000Z');

describe('buildAntiCheatSummary', () => {
  it('обычная работа без вставок не подозрительна', () => {
    const summary = buildAntiCheatSummary({
      startedAt: STARTED,
      finishedAt: STARTED + 5 * 60_000,
      pasteCount: 0,
      pasteChars: 0,
      copyCount: 1,
    });

    expect(summary.elapsedMs).toBe(5 * 60_000);
    expect(summary.suspicious).toBe(false);
    expect(summary.reasons).toEqual([]);
  });

  it('быстрая сдача и большая вставка дают причины', () => {
    const summary = buildAntiCheatSummary({
      startedAt: STARTED,
      finishedAt: STARTED + FAST_SUBMIT_MS / 2,
      pasteCount: 3,
      pasteChars: LARGE_PASTE_CHARS + 50,
      copyCount: 7,
    });

    expect(summary.suspicious).toBe(true);
    expect(summary.reasons).toEqual([
      'работа сдана за 30 с',
      `вставлено ${LARGE_PASTE_CHARS + 50} символов`,
      'вставок: 3',
      'копирований: 7',
    ]);
  });

  it('не падает на отрицательном времени и мусорных числах', () => {
    const summary = buildAntiCheatSummary({
      startedAt: STARTED + 1000,
      finishedAt: STARTED,
      pasteCount: Number.NaN,
      pasteChars: -5,
      copyCount: Number.POSITIVE_INFINITY,
    });

    expect(summary.elapsedMs).toBe(0);
    expect(summary.pasteCount).toBe(0);
    expect(summary.pasteChars).toBe(0);
    expect(summary.copyCount).toBe(0);
  });
});
