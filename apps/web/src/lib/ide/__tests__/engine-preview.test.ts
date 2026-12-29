import { describe, expect, it } from 'vitest';

import { CodeSageEngine } from '../engine';

describe('getPreviewHtml', () => {
  it('не пересобирает предпросмотр, пока файлы не менялись', async () => {
    const engine = new CodeSageEngine(() => {});
    await engine.writeFile('src/styles.css', 'h1 { color: #22c55e; }');

    const first = await engine.getPreviewHtml();
    const second = await engine.getPreviewHtml();

    expect(first).not.toBeNull();
    expect(first).toContain('h1 { color: #22c55e; }');
    // Тот же отпечаток — тот же готовый HTML из кэша, а не новая сборка.
    expect(second).toBe(first);
  });

  it('сбрасывает кэш после правки файла', async () => {
    const engine = new CodeSageEngine(() => {});
    await engine.writeFile('src/styles.css', 'h1 { color: #22c55e; }');
    const first = await engine.getPreviewHtml();

    await engine.writeFile('src/styles.css', 'h1 { color: #ef4444; }');
    const updated = await engine.getPreviewHtml();

    expect(updated).not.toBe(first);
    expect(updated).toContain('h1 { color: #ef4444; }');
  });

  it('честно падает, если точки входа нет', async () => {
    const engine = new CodeSageEngine(() => {});
    await engine.writeFile('README.md', '# пусто');

    await expect(engine.getPreviewHtml()).resolves.toBeNull();
    expect(engine.getStatus().error).toContain('Не найдена точка входа');
  });
});
