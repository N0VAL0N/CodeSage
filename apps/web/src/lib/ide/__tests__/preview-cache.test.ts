import { describe, expect, it } from 'vitest';

import { PREVIEW_CACHE_LIMIT, PreviewCache, previewCacheKey } from '../preview-cache';
import { PREVIEW_CDN, PREVIEW_REACT_VERSION, previewCdnUrl } from '../preview-cdn';

const FILES = [
  { path: 'src/main.tsx', content: 'render(<App />);' },
  { path: 'src/App.tsx', content: 'export default function App() { return null; }' },
];

describe('previewCacheKey', () => {
  it('одинаков для тех же файлов в другом порядке', () => {
    const direct = previewCacheKey({ kind: 'bundle', entry: 'src/main.tsx', files: FILES });
    const reversed = previewCacheKey({
      kind: 'bundle',
      entry: 'src/main.tsx',
      files: [...FILES].reverse(),
    });

    expect(direct).toBe(reversed);
  });

  it('меняется от содержимого файла, точки входа и вида предпросмотра', () => {
    const base = previewCacheKey({ kind: 'bundle', entry: 'src/main.tsx', files: FILES });

    expect(
      previewCacheKey({
        kind: 'bundle',
        entry: 'src/main.tsx',
        files: [FILES[0], { path: 'src/App.tsx', content: 'изменено' }],
      }),
    ).not.toBe(base);
    expect(
      previewCacheKey({ kind: 'bundle', entry: 'src/App.tsx', files: FILES }),
    ).not.toBe(base);
    expect(previewCacheKey({ kind: 'html', entry: 'src/main.tsx', files: FILES })).not.toBe(base);
  });
});

describe('PreviewCache', () => {
  it('отдаёт готовый HTML по тому же отпечатку', () => {
    const cache = new PreviewCache();
    cache.set('key-1', '<html>1</html>');

    expect(cache.get('key-1')).toBe('<html>1</html>');
    expect(cache.get('key-2')).toBeNull();
  });

  it('вытесняет самые старые записи, а не свежие', () => {
    const cache = new PreviewCache(2);
    cache.set('a', '1');
    cache.set('b', '2');
    cache.get('a'); // обращение делает запись свежей
    cache.set('c', '3');

    expect(cache.size).toBe(2);
    expect(cache.get('b')).toBeNull();
    expect(cache.get('a')).toBe('1');
    expect(cache.get('c')).toBe('3');
  });

  it('по умолчанию держит ограниченное число сборок', () => {
    const cache = new PreviewCache();
    for (let index = 0; index <= PREVIEW_CACHE_LIMIT; index += 1) {
      cache.set(`key-${index}`, `html-${index}`);
    }

    expect(cache.size).toBe(PREVIEW_CACHE_LIMIT);
    expect(cache.get('key-0')).toBeNull();
    expect(cache.get(`key-${PREVIEW_CACHE_LIMIT}`)).toBe(`html-${PREVIEW_CACHE_LIMIT}`);
  });
});

describe('previewCdnUrl', () => {
  it('закрепляет версию React без редиректа', () => {
    expect(PREVIEW_REACT_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    expect(previewCdnUrl('react')).toBe(`${PREVIEW_CDN}/react@${PREVIEW_REACT_VERSION}`);
    expect(previewCdnUrl('react-dom', 'client')).toBe(
      `${PREVIEW_CDN}/react-dom@${PREVIEW_REACT_VERSION}/client`,
    );
  });
});
