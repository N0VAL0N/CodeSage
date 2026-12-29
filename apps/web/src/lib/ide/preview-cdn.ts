/**
 * Внешний CDN предпросмотра: React и react-dom в iframe не бандлятся, а
 * подтягиваются нативным ESM-импортом.
 *
 * Версия React закреплена намеренно: `react@18` на esm.sh — это редирект на
 * последний 18.x, а редирект браузер не переиспользует как модуль, поэтому
 * каждая пересборка предпросмотра снова ходила в сеть. Точная версия отдаётся с
 * длинным `Cache-Control`, и повторный рендер берёт модули из кэша браузера —
 * это и есть основная часть ускорения визуала.
 */
export const PREVIEW_CDN = 'https://esm.sh';

/** Версия React/react-dom для предпросмотра: одна на сборку и на `<link>`-подсказки. */
export const PREVIEW_REACT_VERSION = '18.3.1';

/** Адрес модуля на CDN: `previewCdnUrl('react')`, `previewCdnUrl('react-dom', 'client')`. */
export function previewCdnUrl(pkg: 'react' | 'react-dom', subpath?: string): string {
  const base = `${PREVIEW_CDN}/${pkg}@${PREVIEW_REACT_VERSION}`;
  return subpath ? `${base}/${subpath}` : base;
}
