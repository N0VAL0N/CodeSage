import { describe, expect, it } from 'vitest';

import {
  createHtmlPreviewHtml,
  createPreviewHtml,
  createPythonPreviewHtml,
  createStylePreviewHtml,
  inlineHtmlAssets,
} from '../runtime';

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

  it('подсказывает браузеру CDN React, только если бандл на него ссылается', () => {
    const withReact = createPreviewHtml(
      'import { jsx } from "https://esm.sh/react@18.3.1/jsx-runtime";\nimport { createRoot } from "https://esm.sh/react-dom@18.3.1/client";',
    );
    expect(withReact).toContain('<link rel="preconnect" href="https://esm.sh" crossorigin />');
    expect(withReact).toContain(
      '<link rel="modulepreload" href="https://esm.sh/react@18.3.1" crossorigin />',
    );
    expect(withReact).toContain(
      '<link rel="modulepreload" href="https://esm.sh/react-dom@18.3.1/client" crossorigin />',
    );

    const plain = createPreviewHtml('console.log(1);');
    expect(plain).not.toContain('preconnect');
    expect(plain).not.toContain('modulepreload');
  });
});

describe('HTML/CSS/Python preview', () => {
  it('встраивает локальные стили и скрипты по относительным путям', () => {
    const page = inlineHtmlAssets(
      'index.html',
      '<link rel="stylesheet" href="styles.css"><script src="app.js"></script>',
      { 'styles.css': 'body { color: red; }', 'app.js': 'console.log(1);' },
    );

    expect(page).toContain('<style data-vfs>body { color: red; }</style>');
    expect(page).toContain('<script>\nconsole.log(1);\n</script>');
    expect(page).not.toContain('href="styles.css"');
  });

  it('оставляет внешние ссылки и неподключённые ассеты как есть', () => {
    const source = '<link rel="stylesheet" href="https://example.com/a.css"><script src="missing.js"></script>';
    expect(inlineHtmlAssets('index.html', source, {})).toBe(source);
  });

  it('добавляет мост и обработчик ошибок в HTML-предпросмотр', () => {
    const html = createHtmlPreviewHtml('index.html', '<html><body><h1>Hi</h1></body></html>', {});
    expect(html).toContain('codesage-dom-req');
    expect(html).toContain('preview-error');
  });

  it('CSS-only показывает образец страницы и стили', () => {
    const html = createStylePreviewHtml('h1 { color: #22c55e; }');
    expect(html).toContain('<style data-vfs>h1 { color: #22c55e; }</style>');
    expect(html).toContain('Предпросмотр стилей');
  });

  it('Python-предпросмотр экранирует исходник и подключает Pyodide', () => {
    const html = createPythonPreviewHtml('print("</script>")', 'main.py');
    expect(html).toContain('pyodide');
    expect(html).not.toContain('print("</script>")');
    expect(html).toContain('\\u003c/script>');
  });
});
