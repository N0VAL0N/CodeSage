/**
 * Жёсткие правила поведения агента: план → действие в том же ответе и лимит
 * рассуждений без вызова инструмента.
 *
 * Модуль чистый: его используют и клиентский раннер, и серверный стрим, поэтому
 * здесь нет ни OpenAI, ни доступа к окружению.
 */

/**
 * Рассуждение длиннее этого без tool_call считаем «философией»: модель обязана
 * сначала сделать, а потом думать. Порог в символах (~1 500–2 000 токенов) и в
 * строках — второй предохранитель от коротких абзацев без конца.
 */
export const MAX_REASONING_CHARS = 6_000;
export const MAX_REASONING_LINES = 120;

/**
 * Сколько раз просим модель перейти к действию, прежде чем вернуть честную
 * ошибку «сначала сделай, потом думай» и не закрывать шаг плана.
 */
export const MAX_ACTION_RETRIES = 1;

export function reasoningExceedsLimit(reasoning: string | null | undefined): boolean {
  if (!reasoning) return false;
  if (reasoning.length > MAX_REASONING_CHARS) return true;

  let lines = 1;
  for (let index = 0; index < reasoning.length; index += 1) {
    if (reasoning.charCodeAt(index) === 10) {
      lines += 1;
      if (lines > MAX_REASONING_LINES) return true;
    }
  }

  return false;
}

/**
 * Явные маркеры «я только рассказываю о будущей работе». Для кириллицы не
 * используем `\b`: в JS он ASCII-only и на русских словах не срабатывает.
 */
const PLAN_CUE =
  /(?:^|\n)\s*(?:вот\s+|мой\s+)?(?:общий\s+|микро-?)?план(?=\s*[:—–-]|\s*$)|(?:сейчас|далее|затем|потом(?!у)|приступ(?:лю|аю)|начну|начинаю|планирую|собираюсь|буду(?!ч))[^.!?\n]{0,80}?(?:созда|исправ|добав|удал|сдела|прочита|перепиш|провер|выполн)[а-яё]*|(?:создам|исправлю|добавлю|удалю|перепишу|прочитаю|сделаю)|i will|i'll|let me|i am going to|plan:/iu;

const LIST_LINE = /(?:^|\n)\s*(?:\d+[.)]|[-*•])\s+\S/g;

/**
 * Текст похож на план/обещание, а не на итог работы. Нужен только для мягкого
 * случая (обычный режим без автономии): в автономном шаге любой текст без
 * инструментов и патчей уже считается «рассказал, но не сделал».
 */
export function looksLikePlanOnly(text: string | null | undefined): boolean {
  const clean = (text ?? '').trim();
  if (!clean) return false;
  if (PLAN_CUE.test(clean)) return true;

  return (clean.match(LIST_LINE)?.length ?? 0) >= 2;
}

/** Точная фраза-напоминание, которую ждёт пользователь и проверяют тесты. */
export const OVER_THINK_NOTE = 'Сначала сделай, потом думай';

