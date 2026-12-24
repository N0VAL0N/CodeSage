import { describe, expect, it } from 'vitest';

import { detectPreviewEntry, previewUnavailableMessage } from '../preview-entry';

describe('detectPreviewEntry', () => {
  it('предпочитает JS/TS точку входа, если она есть', () => {
    expect(detectPreviewEntry(['src/main.tsx', 'index.html', 'src/styles.css'])).toEqual({
      kind: 'bundle',
      path: 'src/main.tsx',
    });
  });

  it('понимает HTML, CSS и Python без JS-точки входа', () => {
    expect(detectPreviewEntry(['index.html', 'styles.css'])).toEqual({
      kind: 'html',
      path: 'index.html',
    });
    expect(detectPreviewEntry(['src/styles.css'])).toEqual({
      kind: 'style',
      path: 'src/styles.css',
    });
    expect(detectPreviewEntry(['main.py'])).toEqual({ kind: 'python', path: 'main.py' });
  });

  it('называет нативный язык и не обещает браузерную сборку', () => {
    const entry = detectPreviewEntry(['src/main.rs']);
    expect(entry).toEqual({ kind: 'native', path: 'src/main.rs', language: 'Rust' });
    expect(previewUnavailableMessage(entry!)).toContain('Rust');
    expect(previewUnavailableMessage(entry!)).toContain('внешнем тулчейне');
  });

  it('возвращает null для пустой песочницы', () => {
    expect(detectPreviewEntry([])).toBeNull();
  });
});
