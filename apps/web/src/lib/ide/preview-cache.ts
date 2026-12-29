import { sha256Hex } from '@/lib/core/masker/hash';

/**
 * Кэш собранного предпросмотра.
 *
 * Раньше каждый `start_preview` и каждая кнопка «пересобрать» заново читали все
 * файлы, пересобирали бандл esbuild-wasm и заново собирали HTML — даже если ни
 * один файл не менялся. Ключ кэша — отпечаток содержимого файлов и точки входа:
 * пока он тот же, предпросмотр отдаётся мгновенно из памяти.
 *
 * Хранилище маленькое и с вытеснением: держать десятки HTML-страниц с полным
 * бандлом в памяти вкладки незачем.
 */
export const PREVIEW_CACHE_LIMIT = 6;

export interface PreviewCacheSource {
  path: string;
  content: string;
}

export interface PreviewCacheKeyInput {
  /** Вид предпросмотра (`bundle`, `html`, `style`, `python`): у них разные сборки. */
  kind: string;
  entry: string;
  files: readonly PreviewCacheSource[];
}

/**
 * Отпечаток предпросмотра. Пути сортируются: порядок обхода VFS не должен
 * менять ключ, иначе кэш промахивался бы на ровном месте.
 */
export function previewCacheKey(input: PreviewCacheKeyInput): string {
  const files = [...input.files].sort((left, right) => left.path.localeCompare(right.path));
  const payload = [
    input.kind,
    input.entry,
    ...files.map((file) => `${file.path}\u0000${file.content}`),
  ].join('\u0001');

  return sha256Hex(payload);
}

/** LRU поверх Map: свежий ключ переставляется в конец, старый вытесняется первым. */
export class PreviewCache {
  private readonly entries = new Map<string, string>();

  constructor(private readonly limit: number = PREVIEW_CACHE_LIMIT) {}

  get(key: string): string | null {
    const hit = this.entries.get(key);
    if (hit === undefined) return null;

    this.entries.delete(key);
    this.entries.set(key, hit);
    return hit;
  }

  set(key: string, html: string): string {
    this.entries.delete(key);
    this.entries.set(key, html);

    while (this.entries.size > this.limit) {
      const oldest = this.entries.keys().next();
      if (oldest.done) break;
      this.entries.delete(oldest.value);
    }

    return html;
  }

  get size(): number {
    return this.entries.size;
  }

  clear(): void {
    this.entries.clear();
  }
}
