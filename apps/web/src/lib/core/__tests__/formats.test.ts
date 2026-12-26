import { describe, expect, it } from 'vitest';

import {
  CODE_EXTENSIONS,
  PROJECT_IMPORT_EXTENSIONS,
  WORKSPACE_EXTENSIONS,
  WORKSPACE_FORMATS,
  formatForPath,
  isAnalyzedPath,
  isBundlePath,
  isProjectImportFormatPath,
  isWorkspaceFormatPath,
  languageForPath,
  loaderForPath,
} from '../formats';

describe('workspace formats', () => {
  it('описывает код, стили, данные и разметку одним реестром', () => {
    expect(formatForPath('src/App.tsx')).toMatchObject({
      id: 'tsx',
      kind: 'code',
      loader: 'tsx',
    });
    expect(formatForPath('src/styles.css')).toMatchObject({
      id: 'css',
      kind: 'style',
      loader: 'css',
    });
    expect(formatForPath('package.json')).toMatchObject({ id: 'json', loader: 'json' });
    expect(formatForPath('README.md')).toMatchObject({ id: 'markdown', loader: null });
  });

  it('разделяет анализ, бандл и хранение в VFS', () => {
    expect(isAnalyzedPath('src/App.tsx')).toBe(true);
    expect(isAnalyzedPath('src/styles.css')).toBe(false);

    expect(isBundlePath('src/App.tsx')).toBe(true);
    expect(isBundlePath('src/styles.css')).toBe(true);
    expect(isBundlePath('README.md')).toBe(false);

    expect(isWorkspaceFormatPath('README.md')).toBe(true);
    expect(isWorkspaceFormatPath('public/logo.png')).toBe(false);
  });

  it('отдаёт язык парсеру и loader esbuild', () => {
    expect(languageForPath('src/App.tsx')).toBe('tsx');
    expect(languageForPath('src/App.jsx')).toBe('tsx');
    expect(languageForPath('src/App.css')).toBeNull();
    expect(loaderForPath('src/App.mts')).toBe('ts');
    expect(loaderForPath('src/App.cjs')).toBe('js');
    expect(loaderForPath('src/App.css')).toBe('css');
  });

  it('python и нативные языки импортируются и разбираются', () => {
    expect(languageForPath('scripts/release.py')).toBe('python');
    expect(isAnalyzedPath('scripts/release.py')).toBe(true);
    expect(isWorkspaceFormatPath('scripts/release.py')).toBe(true);
    expect(isProjectImportFormatPath('scripts/release.py')).toBe(true);
    expect(languageForPath('src/main.rs')).toBe('rust');
    expect(languageForPath('Program.cs')).toBe('csharp');
    expect(isBundlePath('src/main.rs')).toBe(false);
    expect(isAnalyzedPath('Program.cs')).toBe(true);
  });

  it('не импортирует .env, хотя папка его видит', () => {
    expect(isWorkspaceFormatPath('.env')).toBe(true);
    expect(isProjectImportFormatPath('.env')).toBe(false);
  });

  it('строит accept-списки без дублей и с точкой', () => {
    expect(new Set(CODE_EXTENSIONS).size).toBe(CODE_EXTENSIONS.length);
    expect(new Set(WORKSPACE_EXTENSIONS).size).toBe(WORKSPACE_EXTENSIONS.length);
    expect(CODE_EXTENSIONS).toContain('.tsx');
    expect(WORKSPACE_EXTENSIONS).toContain('.css');
    expect(WORKSPACE_EXTENSIONS).toContain('.py');
    expect(PROJECT_IMPORT_EXTENSIONS).toContain('.cs');
    expect(WORKSPACE_FORMATS.length).toBeGreaterThan(5);
  });
});
