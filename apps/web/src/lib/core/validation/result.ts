/**
 * Результат проверки ввода: одно поле и одна причина, а не набор флагов.
 * Одна форма на все правила (вход, классы, приглашения) — один и тот же вид ответа.
 */
export type Validation<T> = { ok: true; value: T } | { ok: false; error: string };

export function valid<T>(value: T): Validation<T> {
  return { ok: true, value };
}

export function invalid<T = never>(error: string): Validation<T> {
  return { ok: false, error };
}
