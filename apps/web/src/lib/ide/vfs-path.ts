/**
 * Путь внутри виртуальной ФС: всегда абсолютный и без лишних сегментов.
 *
 * Один нормализатор на весь продукт (VFS и мини-терминал), потому что старая
 * регулярка `^\.?\/` ела ведущую точку у каталогов вроде `.github`: путь
 * `.github/workflows` превращался в `/.github/workflows` и «не находился»,
 * хотя файл лежит именно там. Точка — часть имени, а не префикс текущего
 * каталога: `./x` и `x` — одно и то же, `.github/x` — другое имя.
 */
export function normalizeVfsPath(input: string | undefined): string {
  const raw = (input ?? '').replace(/\\/g, '/').trim();
  if (!raw) return '/';

  const parts: string[] = [];
  for (const segment of raw.split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') {
      parts.pop();
      continue;
    }
    parts.push(segment);
  }

  return parts.length > 0 ? `/${parts.join('/')}` : '/';
}

/** Родительский каталог абсолютного пути: `/a/b/c` → `/a/b`, `/a` → `/`. */
export function parentVfsPath(absolutePath: string): string {
  const parts = normalizeVfsPath(absolutePath).split('/').filter(Boolean);
  if (parts.length <= 1) return '/';
  return `/${parts.slice(0, -1).join('/')}`;
}
