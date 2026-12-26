/**
 * Результат сборки предпросмотра.
 *
 * esbuild отдаёт JS и CSS разными output-файлами. Держим их вместе, чтобы
 * воркер мог передать оба, а iframe — вставить стили отдельным `<style>`,
 * не превращая CSS в JS-модуль.
 */
export interface BuildResult {
  js: string;
  css: string;
}

export const EMPTY_BUILD_RESULT: BuildResult = { js: '', css: '' };
