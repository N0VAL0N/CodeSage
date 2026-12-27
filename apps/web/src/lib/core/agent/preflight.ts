/**
 * Форма «предполётной» сводки по проекту, которую читает планер.
 *
 * Сама проверка живёт в движке (анализ проекта + предпросмотр esbuild), а здесь
 * остался только контракт данных: `generateRealtimePlan` опирается на ошибки и
 * «самые тяжёлые файлы», чтобы собрать первый контекст. Модуль не делает
 * сетевых вызовов и ничего не импортирует.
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
