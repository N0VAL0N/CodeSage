/**
 * Поиск и замена по файлам проекта для редактора.
 *
 * Чистые функции без React и VFS: в интерфейсе они получают снимок файлов из
 * песочницы, а в тестах — обычный массив. По умолчанию поиск без учёта
 * регистра, как в VS Code; `caseSensitive` включает точный режим.
 */

export interface ProjectFileText {
  path: string;
  content: string;
}

export interface ProjectSearchMatch {
  path: string;
  /** Одна-based строка и колонка. */
  line: number;
  column: number;
  /** Строка целиком — для превью в списке результатов. */
  text: string;
  /** Длина совпадения: подсветка в превью. */
  length: number;
}

export interface ProjectSearchOptions {
  caseSensitive?: boolean;
  limit?: number;
}

export interface ReplaceResult {
  files: ProjectFileText[];
  replacements: number;
}

export const DEFAULT_SEARCH_LIMIT = 500;

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildPattern(query: string, caseSensitive: boolean): RegExp {
  return new RegExp(escapeRegExp(query), caseSensitive ? 'g' : 'gi');
}

export function searchProjectFiles(
  files: readonly ProjectFileText[],
  query: string,
  options: ProjectSearchOptions = {},
): ProjectSearchMatch[] {
  if (query.length === 0) return [];

  const pattern = buildPattern(query, options.caseSensitive === true);
  const limit = options.limit ?? DEFAULT_SEARCH_LIMIT;
  const matches: ProjectSearchMatch[] = [];

  for (const file of files) {
    const lines = file.content.split('\n');
    for (let index = 0; index < lines.length; index += 1) {
      const text = lines[index].replace(/\r$/, '');
      pattern.lastIndex = 0;
      let found = pattern.exec(text);
      while (found) {
        matches.push({
          path: file.path,
          line: index + 1,
          column: found.index + 1,
          text,
          length: found[0].length,
        });
        if (matches.length >= limit) return matches;
        if (found[0].length === 0) pattern.lastIndex += 1;
        found = pattern.exec(text);
      }
    }
  }

  return matches;
}

export function replaceInProjectFiles(
  files: readonly ProjectFileText[],
  query: string,
  replacement: string,
  options: ProjectSearchOptions = {},
): ReplaceResult {
  if (query.length === 0) {
    return { files: files.map((file) => ({ ...file })), replacements: 0 };
  }

  const pattern = buildPattern(query, options.caseSensitive === true);
  let replacements = 0;

  const next = files.map((file) => {
    pattern.lastIndex = 0;
    let count = 0;
    const content = file.content.replace(pattern, () => {
      count += 1;
      return replacement;
    });
    replacements += count;
    return count > 0 ? { ...file, content } : { ...file };
  });

  return { files: next, replacements };
}
