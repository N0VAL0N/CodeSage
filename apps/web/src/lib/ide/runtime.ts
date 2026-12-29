/**
 * HTML-обёртка для предпросмотра: собранный бандл исполняется как ESM,
 * а ошибки рантайма показываем прямо в iframe, не открывая консоль.
 *
 * Почему здесь литеральные цвета, а не токены: документ живёт в
 * `<iframe sandbox="allow-scripts">` без доступа к нашим CSS-переменным, поэтому
 * палитра ошибки определена в одном месте — `PREVIEW_STYLES`. Ни в одном
 * компоненте воркспейса hex-хардкода нет.
 *
 * Второй скрипт — мост для DOM-агента (`PREVIEW_BRIDGE_SCRIPT`): он отвечает на
 * `postMessage` родительского окна и сам по себе ничего не делает.
 */
import { PREVIEW_BRIDGE_SCRIPT } from './browser/preview-script';
import { PREVIEW_CDN, previewCdnUrl } from './preview-cdn';

const PREVIEW_STYLES = `
      body { margin: 0; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; }
      #preview-error {
        margin: 16px;
        padding: 12px 14px;
        border: 1px solid #f0a9a9;
        border-radius: 12px;
        background: #fdf2f2;
        color: #b42318;
        font: 12px/1.6 ui-monospace, SFMono-Regular, Menlo, monospace;
        white-space: pre-wrap;
      }`;

/**
 * CSS вставляется отдельным `<style>`, а не JS-модулем: esbuild теперь отдаёт
 * его самостоятельным output-файлом. `</style>` внутри CSS экранируем, иначе
 * стиль мог бы закрыть тег раньше времени.
 */
export function escapeStyleText(css: string): string {
  // \u005c — обратный слеш: CSS понимает `\/` как `/`, а HTML-парсер уже не
  // видит закрывающий тег `</style`.
  return css.replace(/<\/style/gi, '<\u005c/style');
}

/** То же для JS: `</script>` внутри строки не должен закрыть тег. */
export function escapeScriptText(code: string): string {
  return code.replace(/<\/script/gi, '<\\/script');
}

const PREVIEW_ERROR_SCRIPT = `(function () {
  function showError(message) {
    var box = document.getElementById("preview-error");
    if (!box && document.body) {
      box = document.createElement("pre");
      box.id = "preview-error";
      box.hidden = true;
      document.body.appendChild(box);
    }
    if (!box) return;
    box.hidden = false;
    box.textContent = "Ошибка в предпросмотре: " + message;
  }
  window.addEventListener("error", function (event) {
    showError(event.message || String(event.error));
  });
  window.addEventListener("unhandledrejection", function (event) {
    showError(String(event.reason));
  });
})();`;

const PREVIEW_ERROR_STYLE = `<style>
  #preview-error {
    margin: 16px;
    padding: 12px 14px;
    border: 1px solid #f0a9a9;
    border-radius: 12px;
    background: #fdf2f2;
    color: #b42318;
    font: 12px/1.6 ui-monospace, SFMono-Regular, Menlo, monospace;
    white-space: pre-wrap;
  }
</style>`;

function injectPreviewRuntime(html: string): string {
  const scripts = `<script>${PREVIEW_ERROR_SCRIPT}</script>\n<script>${PREVIEW_BRIDGE_SCRIPT}</script>`;
  const withHead = /<\/head>/i.test(html)
    ? html.replace(/<\/head>/i, `${PREVIEW_ERROR_STYLE}\n</head>`)
    : html;
  if (/<\/body>/i.test(withHead)) {
    return withHead.replace(/<\/body>/i, `${scripts}\n</body>`);
  }
  return `${withHead}\n${scripts}`;
}

/**
 * Подсказки браузеру о внешних модулях: соединение с CDN и предзагрузка React.
 *
 * Бандл импортирует React нативным ESM-импортом, и без подсказок браузер узнаёт
 * об этом только после разбора модуля — соединение и загрузка идут уже после
 * запуска предпросмотра. `preconnect` + `modulepreload` переносят эту работу на
 * фазу разбора HTML. Ссылки добавляются только когда бандл действительно
 * ссылается на CDN: обычный JS в них не нуждается.
 */
function previewCdnHints(compiledCode: string): string {
  if (!compiledCode.includes(PREVIEW_CDN)) return '';

  const hints = [`    <link rel="preconnect" href="${PREVIEW_CDN}" crossorigin />`];
  const react = previewCdnUrl('react');
  const reactDomClient = previewCdnUrl('react-dom', 'client');
  if (compiledCode.includes(react)) {
    hints.push(`    <link rel="modulepreload" href="${react}" crossorigin />`);
  }
  if (compiledCode.includes(reactDomClient)) {
    hints.push(`    <link rel="modulepreload" href="${reactDomClient}" crossorigin />`);
  }

  return `\n${hints.join('\n')}`;
}

export function createPreviewHtml(compiledCode: string, css = ''): string {
  const styleBlock = css.trim().length > 0
    ? `\n    <style data-vfs>${escapeStyleText(css)}</style>`
    : '';
  const cdnHints = previewCdnHints(compiledCode);

  return `<!DOCTYPE html>
<html lang="ru">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />${cdnHints}
    <style>${PREVIEW_STYLES}
    </style>${styleBlock}
  </head>
  <body>
    <div id="root"></div>
    <pre id="preview-error" hidden></pre>
    <script>
      (function () {
        var box = null;
        function showError(message) {
          box = box || document.getElementById("preview-error");
          if (!box) return;
          box.hidden = false;
          box.textContent = "Ошибка в предпросмотре: " + message;
        }
        window.addEventListener("error", function (event) {
          showError(event.message || String(event.error));
        });
        window.addEventListener("unhandledrejection", function (event) {
          showError(String(event.reason));
        });
      })();
    </script>
    <script>${PREVIEW_BRIDGE_SCRIPT}
    </script>
    <script type="module">
${escapeScriptText(compiledCode)}
    </script>
  </body>
</html>`;
}

function normalizePreviewPath(path: string): string {
  const parts: string[] = [];
  for (const segment of path.replace(/\\/g, '/').split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') parts.pop();
    else parts.push(segment);
  }
  return parts.join('/');
}

function resolveHtmlAsset(htmlPath: string, request: string, files: Record<string, string>): string | null {
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(request)) return null;
  const clean = request.split(/[?#]/)[0];
  if (!clean) return null;

  const dir = htmlPath.includes('/') ? htmlPath.slice(0, htmlPath.lastIndexOf('/')) : '';
  const relative = normalizePreviewPath(dir ? `${dir}/${clean}` : clean);
  if (files[relative] !== undefined) return relative;

  const root = normalizePreviewPath(clean);
  return files[root] !== undefined ? root : null;
}

/** Встраивает локальные `<link rel="stylesheet">` и `<script src>` в HTML-страницу. */
export function inlineHtmlAssets(htmlPath: string, html: string, files: Record<string, string>): string {
  let output = html;

  output = output.replace(/<link\b[^>]*>/gi, (tag) => {
    if (!/\brel\s*=\s*["']?stylesheet/i.test(tag)) return tag;
    const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
    if (!href) return tag;
    const asset = resolveHtmlAsset(htmlPath, href, files);
    if (!asset) return tag;
    return `<style data-vfs>${escapeStyleText(files[asset])}</style>`;
  });

  output = output.replace(
    /<script\b[^>]*\bsrc\s*=\s*["'][^"']+["'][^>]*>\s*<\/script>/gi,
    (tag) => {
      const src = /\bsrc\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
      if (!src) return tag;
      const asset = resolveHtmlAsset(htmlPath, src, files);
      if (!asset) return tag;
      const attrs = (tag.match(/^<script\b([^>]*)>/i)?.[1] ?? '').replace(
        /\bsrc\s*=\s*["'][^"']+["']/i,
        '',
      ).trim();
      const open = attrs ? `<script ${attrs}>` : '<script>';
      return `${open}\n${escapeScriptText(files[asset])}\n</script>`;
    },
  );

  return output;
}

export function createHtmlPreviewHtml(htmlPath: string, html: string, files: Record<string, string>): string {
  return injectPreviewRuntime(inlineHtmlAssets(htmlPath, html, files));
}

/** CSS-only проект: показываем образец страницы, чтобы стили было видно без HTML. */
export function createStylePreviewHtml(css: string): string {
  return `<!DOCTYPE html>
<html lang="ru">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <style data-vfs>${escapeStyleText(css)}</style>
    ${PREVIEW_ERROR_STYLE}
  </head>
  <body>
    <main class="preview-sample" style="max-width: 720px; margin: 0 auto; padding: 24px; font-family: system-ui, sans-serif;">
      <h1>Предпросмотр стилей</h1>
      <p>Так выглядит типовая страница с вашим CSS: заголовок, текст, кнопка и карточка.</p>
      <p><button type="button">Кнопка</button></p>
      <div class="card" style="padding: 16px; border: 1px solid #ddd; border-radius: 12px;">
        <h2>Карточка</h2>
        <p>Элементы с классами <code>.preview-sample</code> и <code>.card</code>.</p>
      </div>
      <pre id="preview-error" hidden></pre>
    </main>
    <script>${PREVIEW_ERROR_SCRIPT}</script>
    <script>${PREVIEW_BRIDGE_SCRIPT}</script>
  </body>
</html>`;
}

/** Python в браузере: Pyodide подгружается лениво из CDN и печатает stdout в страницу. */
export function createPythonPreviewHtml(source: string, filePath = 'main.py'): string {
  const payload = JSON.stringify(source).replace(/</g, '\\u003c');
  const safePath = JSON.stringify(filePath).replace(/</g, '\\u003c');
  return `<!DOCTYPE html>
<html lang="ru">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    ${PREVIEW_ERROR_STYLE}
    <style>
      body { margin: 0; font-family: system-ui, sans-serif; }
      #python-output { margin: 16px; padding: 12px 14px; border: 1px solid #ddd; border-radius: 12px; white-space: pre-wrap; font: 12px/1.6 ui-monospace, SFMono-Regular, Menlo, monospace; }
    </style>
  </head>
  <body>
    <pre id="python-output">Загружаю Python (Pyodide)…</pre>
    <pre id="preview-error" hidden></pre>
    <script>${PREVIEW_ERROR_SCRIPT}</script>
    <script>${PREVIEW_BRIDGE_SCRIPT}</script>
    <script src="https://cdn.jsdelivr.net/pyodide/v0.26.4/full/pyodide.js"></script>
    <script>
      (async function () {
        var out = document.getElementById("python-output");
        if (typeof loadPyodide !== "function") {
          out.textContent = "Не удалось загрузить Pyodide (нужен интернет). Файл: " + ${safePath};
          return;
        }
        out.textContent = "";
        try {
          var pyodide = await loadPyodide({ indexURL: "https://cdn.jsdelivr.net/pyodide/v0.26.4/full/" });
          pyodide.setStdout({ batched: function (line) { out.textContent += line + "\\n"; } });
          pyodide.setStderr({ batched: function (line) { out.textContent += line + "\\n"; } });
          var result = await pyodide.runPythonAsync(${payload});
          if (result !== undefined) out.textContent += String(result) + "\\n";
        } catch (error) {
          out.textContent += "Ошибка Python: " + (error && error.message ? error.message : String(error));
        }
      })();
    </script>
  </body>
</html>`;
}
