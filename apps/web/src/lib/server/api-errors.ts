import { NextResponse } from 'next/server';

/**
 * Общие ответы API аккаунтов и классов.
 *
 * Одна и та же ошибка БД не должна в каждом роуте превращаться в разный текст:
 * «не настроена» и «упала» — разные ситуации для пользователя, и обе не 500.
 */

/** Postgres: нарушение уникального ключа (`23505`). */
export function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === '23505'
  );
}

export function tooManyRequests(message: string, retryAfterSec: number): NextResponse {
  return NextResponse.json(
    { error: message },
    { status: 429, headers: { 'Retry-After': String(retryAfterSec) } },
  );
}

/**
 * БД недоступна: без `DATABASE_URL` продукт обязан работать дальше (демо,
 * локальная разработка), поэтому это 503 с понятным текстом, а не 500.
 */
export function databaseUnavailable(error: unknown): NextResponse {
  console.error('[DB]', error);

  const notConfigured = error instanceof Error && /DATABASE_URL/.test(error.message);

  return NextResponse.json(
    {
      error: notConfigured
        ? 'База данных не настроена: аккаунты и классы временно недоступны'
        : 'База данных недоступна: попробуйте позже',
    },
    { status: 503 },
  );
}

/** Тело запроса читаем один раз и никогда не роняем роут на битом JSON. */
export async function readJson(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const parsed: unknown = await req.json();
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // ниже вернём null: роут ответит 400
  }

  return null;
}
