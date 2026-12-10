/**
 * HTML-обёртка для предпросмотра: собранный бандл исполняется как ESM,
 * а ошибки рантайма показываем прямо в iframe, не открывая консоль.
 */
export function createPreviewHtml(compiledCode: string): string {
  return `<!DOCTYPE html>
<html lang="ru">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <style>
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
      }
    </style>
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
    <script type="module">
${compiledCode}
    </script>
  </body>
</html>`;
}
