import { describe, expect, it } from 'vitest';

import { createPreviewHtml } from '../runtime';

describe('createPreviewHtml', () => {
  it('вставляет CSS отдельным style и оставляет JS-бандл в модуле', () => {
    const html = createPreviewHtml('console.log("ok");', 'body { color: #22c55e; }');

    expect(html).toContain('<style data-vfs>body { color: #22c55e; }</style>');
    expect(html).toContain('<script type="module">\nconsole.log("ok");\n    </script>');
  });

  it('не добавляет пустой style', () => {
    expect(createPreviewHtml('console.log(1);')).not.toContain('data-vfs');
  });

  it('экранирует закрывающий style внутри CSS', () => {
    const html = createPreviewHtml('console.log(1);', 'body {}</style><script>alert(1)</script>');

    // В HTML не должно остаться `</style` от пользовательского CSS.
    expect(html).toMatch(/body \{\}<\\+\/style><script>alert\(1\)<\/script>/);
    expect(html).not.toContain('body {}</style><script>');
  });
});
