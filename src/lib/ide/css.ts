/**
 * CSS-импорт для предпросмотра.
 *
 * esbuild-wasm собирает один JS-бандл: отдельный CSS-файл в iframe доставить
 * некуда, поэтому CSS-модуль превращается в JS, который при исполнении создаёт
 * `<style>`. Так `import "./styles.css"` работает и в воркере, и на главном
 * потоке, а стили попадают в документ до первого рендера.
 */

function stringLiteral(value: string): string {
  // `</script>` внутри инлайн-бандла закрыл бы тег раньше времени, поэтому
  // экранируем `<` как `\u003c` — для JS-строки это тот же символ.
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

export function cssInjectionModule(path: string, css: string): string {
  return [
    `const css = ${stringLiteral(css)};`,
    `if (typeof document !== "undefined") {`,
    `  const style = document.createElement("style");`,
    `  style.dataset.vfs = ${stringLiteral(path)};`,
    `  style.textContent = css;`,
    `  (document.head ?? document.body).appendChild(style);`,
    `}`,
    '',
  ].join('\n');
}
