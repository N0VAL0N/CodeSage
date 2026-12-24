import { describe, expect, it } from 'vitest';

import { monacoLanguageForPath } from '../editor-language';
import {
  DEFAULT_EDITOR_SETTINGS,
  normalizeEditorSettings,
  parseEditorSettings,
} from '../editor-settings';
import {
  closeTabPath,
  normalizeTabPaths,
  openTabPath,
  parseTabPaths,
} from '../editor-tabs';
import { prettierParserForPath } from '../format';
import {
  replaceInProjectFiles,
  searchProjectFiles,
} from '../project-search';

describe('настройки редактора', () => {
  it('подставляет значения по умолчанию и чинит мусор', () => {
    expect(parseEditorSettings(null)).toEqual(DEFAULT_EDITOR_SETTINGS);
    expect(parseEditorSettings('{oops')).toEqual(DEFAULT_EDITOR_SETTINGS);
    expect(normalizeEditorSettings({ fontSize: 999, tabSize: 1 })).toMatchObject({
      fontSize: 24,
      tabSize: 2,
    });
    expect(normalizeEditorSettings({ theme: 'neon' as never }).theme).toBe('auto');
  });

  it('сохраняет валидные настройки', () => {
    expect(
      normalizeEditorSettings({
        fontSize: 16,
        tabSize: 4,
        wordWrap: false,
        minimap: false,
        autoSave: false,
        theme: 'dark',
      }),
    ).toEqual({
      fontSize: 16,
      tabSize: 4,
      wordWrap: false,
      minimap: false,
      autoSave: false,
      theme: 'dark',
    });
  });
});

describe('вкладки редактора', () => {
  it('открывает файл в конец, без дублей, и закрывает', () => {
    const first = openTabPath([], 'src/App.tsx');
    const second = openTabPath(first, 'src/main.tsx');
    expect(second).toEqual(['src/App.tsx', 'src/main.tsx']);
    expect(openTabPath(second, 'src/App.tsx')).toEqual(['src/main.tsx', 'src/App.tsx']);
    expect(closeTabPath(second, 'src/App.tsx')).toEqual(['src/main.tsx']);
  });

  it('нормализует пути и режет список до лимита', () => {
    expect(normalizeTabPaths(['/a.ts', 'a.ts', 42, '', 'b.ts'])).toEqual(['a.ts', 'b.ts']);
    const many = Array.from({ length: 20 }, (_, index) => `file-${index}.ts`);
    expect(normalizeTabPaths(many)).toHaveLength(12);
    expect(parseTabPaths('not json')).toEqual([]);
  });
});

describe('язык Monaco и Prettier', () => {
  it('выбирает язык по расширению', () => {
    expect(monacoLanguageForPath('src/App.tsx')).toBe('typescript');
    expect(monacoLanguageForPath('src/styles.css')).toBe('css');
    expect(monacoLanguageForPath('main.py')).toBe('python');
    expect(monacoLanguageForPath('Program.cs')).toBe('csharp');
    expect(monacoLanguageForPath('README.unknown')).toBe('plaintext');
  });

  it('называет парсер Prettier только для поддерживаемых форматов', () => {
    expect(prettierParserForPath('src/App.tsx')).toBe('typescript');
    expect(prettierParserForPath('README.md')).toBeNull();
    expect(prettierParserForPath('main.py')).toBeNull();
  });
});

describe('поиск и замена по проекту', () => {
  const files = [
    { path: 'src/a.ts', content: 'const count = 0;\nconst total = count + 1;' },
    { path: 'src/b.ts', content: 'export const Counter = () => 1;' },
  ];

  it('ищет без учёта регистра и сообщает строку и колонку', () => {
    const matches = searchProjectFiles(files, 'count', { caseSensitive: false });
    expect(matches).toHaveLength(3);
    expect(matches[0]).toMatchObject({ path: 'src/a.ts', line: 1, column: 7 });
    expect(searchProjectFiles(files, 'COUNT', { caseSensitive: true })).toHaveLength(0);
  });

  it('ищет буквальную строку, а не регулярное выражение', () => {
    const matches = searchProjectFiles(files, 'count + 1');
    expect(matches).toHaveLength(1);
    expect(searchProjectFiles(files, '.*')).toHaveLength(0);
  });

  it('заменяет во всех файлах и считает совпадения', () => {
    const result = replaceInProjectFiles(files, 'count', 'value', { caseSensitive: false });
    expect(result.replacements).toBe(3);
    expect(result.files[0].content).toBe('const value = 0;\nconst total = value + 1;');
    expect(result.files[1].content).toContain('value');
  });
});
