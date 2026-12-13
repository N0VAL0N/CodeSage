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
function escapeStyleText(css: string): string {
  // \u005c — обратный слеш: CSS понимает `\/` как `/`, а HTML-парсер уже не
  // видит закрывающий тег `</style`.
  return css.replace(/<\/style/gi, '<\u005c/style');
}

export function createPreviewHtml(compiledCode: string, css = ''): string {
  const styleBlock = css.trim().length > 0
    ? `\n    <style data-vfs>${escapeStyleText(css)}</style>`
    : '';

  return `<!DOCTYPE html>
<html lang="ru">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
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
${compiledCode}
    </script>
  </body>
</html>`;
}
