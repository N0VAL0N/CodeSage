import { validateCode } from '../validation/validator';

/**
 * Предполётная проверка проекта перед планированием.
 *
 * До вызова модели считаем только то, что считается локально: статический
 * разбор TS/TSX (ESLint + парсер) и «самые тяжёлые файлы» — они первыми попадают
 * в контекст. Настоящая сборка (esbuild) остаётся в движке: она поднимается
 * вместе с предпросмотром и требует VFS, поэтому здесь её нет.
 *
 * Модуль не делает сетевых вызовов: всё на устройстве.
 */

export interface PreflightError {
  path: string;
  message: string;
}

export interface PreflightStats {
  totalFiles: number;
  /** Файлы по убыванию размера: кандидаты на skeleton вместо полного текста. */
  heaviestFiles: string[];
  /** Суммарный размер в символах — грубая мера «сколько тут контекста». */
  totalChars: number;
}

export interface PreflightResult {
  hasErrors: boolean;
  errors: PreflightError[];
  stats: PreflightStats;
}

const LINTABLE = /\.(ts|tsx)$/;
const HEAVIEST_LIMIT = 5;

function toMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function runPreflight(
  files: Array<{ path: string; content: string }>,
): Promise<PreflightResult> {
  const errors: PreflightError[] = [];
  const fileSizes: Array<{ path: string; size: number }> = [];
  let totalChars = 0;

  // Последовательно: ESLint создаётся на файл, и параллельные инстансы на
  // большом проекте едят память быстрее, чем экономят время.
  for (const file of files) {
    fileSizes.push({ path: file.path, size: file.content.length });
    totalChars += file.content.length;

    if (!LINTABLE.test(file.path)) continue;

    try {
      const result = await validateCode(file.content, file.path);
      for (const error of result.errors) {
        errors.push({
          path: file.path,
          message: error.line > 0 ? `Строка ${error.line}: ${error.message}` : error.message,
        });
      }
    } catch (error: unknown) {
      // Ошибка разбора одного файла не должна валить проверку всего проекта.
      errors.push({ path: file.path, message: toMessage(error) });
    }
  }

  const heaviestFiles = [...fileSizes]
    .sort((a, b) => b.size - a.size)
    .slice(0, HEAVIEST_LIMIT)
    .map((file) => file.path);

  return {
    hasErrors: errors.length > 0,
    errors,
    stats: { totalFiles: files.length, heaviestFiles, totalChars },
  };
}
