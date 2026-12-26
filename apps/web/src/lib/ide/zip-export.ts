import { strToU8, zipSync } from 'fflate';

import { isProjectImportFormatPath } from '@/lib/core/formats';

import { isWorkspacePath } from './persistence';

/**
 * ZIP-выгрузка проекта из виртуальной ФС.
 *
 * В архив попадают только текстовые форматы воркспейса: служебные каталоги,
 * `.git`, `node_modules` и `.env` с секретами остаются в песочнице. fflate —
 * MIT, работает в браузере без Node-полифилов.
 */
export function buildProjectZip(files: Record<string, string>): Uint8Array {
  const entries: Record<string, Uint8Array> = {};

  for (const [path, content] of Object.entries(files)) {
    const clean = path.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!clean || !isWorkspacePath(clean) || !isProjectImportFormatPath(clean)) continue;
    entries[clean] = strToU8(content);
  }

  return zipSync(entries, { level: 6 });
}

/** Транслитерация кириллицы в ASCII для безопасного имени файла на любой ОС. */
const CYRILLIC_TO_LATIN: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z',
  и: 'i', й: 'i', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
  с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch',
  ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
};

/** Безопасное имя файла архива: `Мой проект` → `moi-proekt.zip`. */
export function zipFileName(projectName: string): string {
  const slug = projectName
    .trim()
    .toLowerCase()
    .replace(/[а-яё]/g, (letter) => CYRILLIC_TO_LATIN[letter] ?? '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  return `${slug.length > 0 ? slug : 'codesage'}.zip`;
}

export function downloadProjectZip(projectName: string, files: Record<string, string>): number {
  const archive = buildProjectZip(files);
  const blob = new Blob([archive as BlobPart], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = zipFileName(projectName);
  anchor.click();
  URL.revokeObjectURL(url);
  return Object.keys(files).length;
}
