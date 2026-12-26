import { CORE_CONFIG } from '../config';

export const INJECTION_REGEXES: RegExp[] = [
  ...CORE_CONFIG.INJECTION_PATTERNS,
  /run\s+this/i,
  /execute\s+script/i,
  /ignore\s+instructions/i,
];

/**
 * Проверяет текст на наличие паттернов инъекций.
 */
export function findInjectionPattern(text: string): string | null {
  for (const regex of INJECTION_REGEXES) {
    if (regex.test(text)) {
      return regex.source;
    }
  }
  return null;
}

/**
 * Проверяет файл на признаки скрипта (шебанг, исполняемые команды).
 */
export function isScriptLike(filePath: string, content: string): boolean {
  // Явные скриптовые расширения. Python — язык проекта, а не признак
  // инъекции; его контролируют паттерны в строках/комментариях.
  if (/\.(sh|bash|zsh|bat|cmd|ps1|rb|pl)$/i.test(filePath)) {
    return true;
  }

  // Шебанг в начале файла
  if (/^#!/.test(content.trim())) {
    return true;
  }

  return false;
}