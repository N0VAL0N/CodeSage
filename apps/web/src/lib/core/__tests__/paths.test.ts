import { describe, it, expect } from 'vitest';
import { PROJECT_IMPORT_EXTENSIONS, WORKSPACE_EXTENSIONS } from '../formats';
import {
  isAnalysisExcludedPath,
  isGeneratedAssetPath,
  isIgnoredPath,
  isProjectImportPath,
  isSupportedPath,
  isWorkspaceTextPath,
  normalizeProjectPath,
  SUPPORTED_EXTENSIONS,
} from '../paths';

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
    expect(isSupportedPath('scripts/release.py')).toBe(true);
    expect(isSupportedPath('README.md')).toBe(false);
  });
});

describe('форматы воркспейса', () => {
  it('CSS — полноценный формат песочницы, но не код для скелета', () => {
    expect(isSupportedPath('src/styles.css')).toBe(false);
    expect(isWorkspaceTextPath('src/styles.css')).toBe(true);
    expect(isProjectImportPath('src/styles.css')).toBe(true);
  });

  it('импорт принимает стили, разметку и конфиги', () => {
    expect(isProjectImportPath('src/App.tsx')).toBe(true);
    expect(isProjectImportPath('README.md')).toBe(true);
    expect(isProjectImportPath('index.html')).toBe(true);
    expect(isProjectImportPath('package.json')).toBe(true);
    expect(isProjectImportPath('styles/main.scss')).toBe(true);
  });

  it('не тащит секреты и не код, который не разбирается', () => {
    expect(isWorkspaceTextPath('.env')).toBe(true);
    expect(isProjectImportPath('.env')).toBe(false);
    expect(isProjectImportPath('scripts/release.py')).toBe(true);
    expect(isProjectImportPath('public/logo.png')).toBe(false);
  });

  it('списки расширений выводятся из реестра', () => {
    expect(SUPPORTED_EXTENSIONS).toContain('.tsx');
    expect(SUPPORTED_EXTENSIONS).not.toContain('.css');
    expect(WORKSPACE_EXTENSIONS).toContain('.css');
    expect(WORKSPACE_EXTENSIONS).toContain('.html');
    expect(PROJECT_IMPORT_EXTENSIONS).toContain('.css');
    expect(PROJECT_IMPORT_EXTENSIONS).not.toContain('.env');
  });
});

describe('импорт папки целиком: тесты остаются в песочнице', () => {
  it('тесты и декларации в песочницу попадают, а в анализ — нет', () => {
    expect(isProjectImportPath('src/lib/core/__tests__/detector.test.ts')).toBe(true);
    expect(isProjectImportPath('src/App.test.tsx')).toBe(true);
    expect(isProjectImportPath('types/global.d.ts')).toBe(true);
    expect(isSupportedPath('src/App.test.tsx')).toBe(false);
    expect(isSupportedPath('types/global.d.ts')).toBe(false);
    expect(isIgnoredPath('src/App.test.tsx')).toBe(false);
  });
});

describe('isIgnoredPath', () => {
  it('не пускает зависимости, сборки, тулчейны и сгенерированные ассеты', () => {
    const ignored = [
      'node_modules/next/index.js',
      '.git/config',
      '.next/types/routes.d.ts',
      '.turbo/cache/a.json',
      '.runtime/esbuild-wasm/main.js',
      '.vercel/output/config.json',
      'apps/web/dist/chunk.js',
      'apps/web/build/main.js',
      'out/main.js',
      'apps/desktop/src-tauri/target/debug/build.rs',
      'coverage/lcov.info',
      'vendor/lib.js',
      'apps/web/public/monaco/vs/loader.js',
      'apps/web/public/wasm/esbuild.js',
      'public/esbuild/worker.js',
    ];

    for (const path of ignored) {
      expect(isIgnoredPath(path), path).toBe(true);
    }

    expect(isIgnoredPath('apps/web/src/lib/core/pipeline.ts')).toBe(false);
    expect(isIgnoredPath('public/logo.svg')).toBe(false);
  });
});

describe('isAnalysisExcludedPath', () => {
  it('добавляет к служебным путям тесты, декларации и минифицированные бандлы', () => {
    expect(isAnalysisExcludedPath('src/lib/core/__tests__/detector.test.ts')).toBe(true);
    expect(isAnalysisExcludedPath('src/hooks/use-plan.test.ts')).toBe(true);
    expect(isAnalysisExcludedPath('types/global.d.ts')).toBe(true);
    expect(isAnalysisExcludedPath('public/app.min.js')).toBe(true);
    expect(isAnalysisExcludedPath('node_modules/next/index.js')).toBe(true);
    expect(isAnalysisExcludedPath('src/lib/core/pipeline.ts')).toBe(false);
  });
});

describe('isGeneratedAssetPath', () => {
  it('ловит только копии node_modules под public', () => {
    expect(isGeneratedAssetPath('apps/web/public/monaco/vs/editor.js')).toBe(true);
    expect(isGeneratedAssetPath('public/wasm/tree-sitter.wasm')).toBe(true);
    expect(isGeneratedAssetPath('public/esbuild/esbuild.js')).toBe(true);
    expect(isGeneratedAssetPath('src/lib/monaco.ts')).toBe(false);
    expect(isGeneratedAssetPath('public/index.html')).toBe(false);
  });
});
