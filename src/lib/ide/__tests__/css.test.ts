import { describe, expect, it } from 'vitest';

import { cssInjectionModule } from '../css';

describe('cssInjectionModule', () => {
  it('вставляет стили в документ побочным эффектом импорта', () => {
    const source = cssInjectionModule('src/styles.css', 'body { color: #22c55e; }');

    expect(source).toContain('document.createElement("style")');
    expect(source).toContain('style.textContent = css');
    expect(source).toContain('body { color: #22c55e; }');
    expect(source).toContain('src/styles.css');
  });

  it('не даёт CSS закрыть инлайн-скрипт предпросмотра', () => {
    const source = cssInjectionModule('src/x.css', '</script><script>alert(1)</script>');

    expect(source).not.toContain('</script>');
    expect(source).toContain('\\u003c/script>');
  });
});
