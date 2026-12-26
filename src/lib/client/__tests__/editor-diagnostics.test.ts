import { describe, expect, it } from 'vitest';

import {
  EXTERNAL_DIAGNOSTIC_CODES,
  externalPackageImports,
  missingExternalPackages,
  packageNameFromSpecifier,
} from '../editor-diagnostics';

describe('editor external diagnostics', () => {
  it('находит внешние пакеты и не трогает локальные импорты', () => {
    const source = [
      'import React from "react";',
      'import { createRoot } from "react-dom/client";',
      'import { cn } from "@/lib/utils";',
      'import App from "./App";',
      'import data from "@scope/pkg/sub";',
    ].join('\n');

    expect(externalPackageImports(source)).toEqual(['react', 'react-dom', '@scope/pkg']);
    expect(packageNameFromSpecifier('react-dom/client')).toBe('react-dom');
  });

  it('показывает баннер только без package.json', () => {
    const source = 'import React from "react";';

    expect(missingExternalPackages(source, ['src/App.tsx'])).toEqual(['react']);
    expect(missingExternalPackages(source, ['src/App.tsx', 'package.json'])).toEqual([]);
    expect(missingExternalPackages('import App from "./App";', ['src/App.tsx'])).toEqual([]);
  });

  it('игнорирует только коды неразрешённых модулей', () => {
    expect([...EXTERNAL_DIAGNOSTIC_CODES]).toEqual([2307, 2792, 7016]);
  });
});
