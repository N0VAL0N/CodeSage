import { describe, it, expect } from 'vitest';
import { isIgnoredPath, isSupportedPath, normalizeProjectPath } from '../paths';

describe('normalizeProjectPath', () => {
  it('убирает Windows-разделители и ведущий ./', () => {
    expect(normalizeProjectPath('./src\\app\\page.tsx')).toBe('src/app/page.tsx');
    expect(normalizeProjectPath('src/lib/index.ts')).toBe('src/lib/index.ts');
  });
});

describe('isSupportedPath', () => {
  it('берёт обычный исходник', () => {
    expect(isSupportedPath('src/app/page.tsx')).toBe(true);
    expect(isSupportedPath('src/lib/client/project-files.ts')).toBe(true);
  });

  it('пропускает папки тестов целиком', () => {
    // Регресс: детектор инъекций блокировал проект из-за литералов в тестах.
    expect(isSupportedPath('src/lib/core/injection/__tests__/detector.test.ts')).toBe(false);
    expect(isSupportedPath('src/lib/core/__tests__/pipeline.test.ts')).toBe(false);
    expect(isSupportedPath('tests/e2e/flow.ts')).toBe(false);
    expect(isSupportedPath('src/__mocks__/fetch.ts')).toBe(false);
  });

  it('пропускает тестовые файлы рядом с исходниками', () => {
    expect(isSupportedPath('src/hooks/use-plan.test.ts')).toBe(false);
    expect(isSupportedPath('src/components/Button.spec.tsx')).toBe(false);
    expect(isSupportedPath('src/components/Button.stories.tsx')).toBe(false);
  });

  it('не путает исходники с похожими именами', () => {
    expect(isSupportedPath('src/lib/contest.ts')).toBe(true);
    expect(isSupportedPath('src/lib/testing-utils/helpers.ts')).toBe(true);
    expect(isSupportedPath('src/lib/test-utils.ts')).toBe(true);
  });

  it('пропускает служебное и не наш язык', () => {
    expect(isSupportedPath('node_modules/next/index.js')).toBe(false);
    expect(isSupportedPath('.next/types/routes.d.ts')).toBe(false);
    expect(isSupportedPath('types/global.d.ts')).toBe(false);
    expect(isSupportedPath('public/app.min.js')).toBe(false);
    expect(isSupportedPath('scripts/release.py')).toBe(false);
    expect(isSupportedPath('README.md')).toBe(false);
  });
});

describe('isIgnoredPath', () => {
  it('тесты игнорируются, даже если расширение поддерживается', () => {
    expect(isIgnoredPath('src/lib/core/__tests__/detector.test.ts')).toBe(true);
    expect(isIgnoredPath('src/lib/core/pipeline.ts')).toBe(false);
  });
});
