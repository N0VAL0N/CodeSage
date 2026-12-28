import { describe, expect, it } from 'vitest';

import {
  FILE_TOO_LARGE_MARKER,
  MAX_FILE_CHUNK_CHARS,
  MIN_FILE_CONTENT_CHARS,
  formatToolArgsForLog,
  isFileTooLargeError,
  isPlaceholderContent,
  parseToolArguments,
  validateToolCallBeforeExecution,
} from '../tool-args';

describe('parseToolArguments', () => {
  it('принимает полный JSON-объект и пустые аргументы', () => {
    expect(parseToolArguments('{"path":"src/App.tsx","content":"export const x = 1;"}')).toMatchObject({
      ok: true,
      args: { path: 'src/App.tsx', content: 'export const x = 1;' },
    });
    expect(parseToolArguments('')).toMatchObject({ ok: true, args: {} });
    expect(parseToolArguments('  {}  ')).toMatchObject({ ok: true, args: {} });
  });

  it('не превращает неполный JSON в пустой объект', () => {
    const broken = parseToolArguments('{"path":"src/Home.tsx","content":"export const');
    expect(broken.ok).toBe(false);
    expect(broken.args).toEqual({});
    expect(broken.error).toContain('неполный');
    expect(broken.raw).toBe('{"path":"src/Home.tsx","content":"export const');

    expect(parseToolArguments('{"path": }').ok).toBe(false);
    expect(parseToolArguments('[]').ok).toBe(false);
  });
});

describe('validateToolCallBeforeExecution', () => {
  it('требует path у create_file и называет инструмент', () => {
    const message = validateToolCallBeforeExecution('create_file', { content: 'export const x = 1;' });
    expect(message).toContain('Ты вызвал create_file без path. Укажи path первым аргументом');
    expect(validateToolCallBeforeExecution('create_file', { path: 'src/A.tsx' })).toContain(
      'content обязателен',
    );
  });

  it('требует path у delete_file и read_file', () => {
    expect(validateToolCallBeforeExecution('delete_file', {})).toContain('delete_file без path');
    expect(validateToolCallBeforeExecution('read_file', { path: '   ' })).toContain(
      'read_file без path',
    );
    expect(validateToolCallBeforeExecution('read_file', { path: 'src/A.tsx' })).toBeNull();
  });

  it('не ограничивает размер нового create_file: файл пишется целиком за вызов', () => {
    expect(
      validateToolCallBeforeExecution('create_file', {
        path: 'src/styles.css',
        content: 'a'.repeat(MAX_FILE_CHUNK_CHARS + 1),
      }),
    ).toBeNull();
    expect(
      validateToolCallBeforeExecution('create_file', {
        path: 'src/huge.tsx',
        content: 'a'.repeat(MAX_FILE_CHUNK_CHARS * 4),
      }),
    ).toBeNull();
  });

  it('отклоняет create_file с overwrite: true больше лимита и велит разбить файл на части', () => {
    const message = validateToolCallBeforeExecution('create_file', {
      path: 'src/App.tsx',
      content: 'a'.repeat(MAX_FILE_CHUNK_CHARS + 1),
      overwrite: true,
    });

    expect(message).toContain(FILE_TOO_LARGE_MARKER);
    expect(message).toContain('Разбей на части');
    expect(message).toContain('append_file');
    expect(message).toContain('SEARCH/REPLACE');
    expect(isFileTooLargeError(message)).toBe(true);
    expect(
      validateToolCallBeforeExecution('create_file', {
        path: 'src/App.tsx',
        content: 'a'.repeat(MAX_FILE_CHUNK_CHARS),
        overwrite: true,
      }),
    ).toBeNull();
  });

  it('проверяет аргументы append_file: path, непустой content и лимит части', () => {
    expect(validateToolCallBeforeExecution('append_file', { content: 'x' })).toContain(
      'append_file без path',
    );
    expect(validateToolCallBeforeExecution('append_file', { path: 'src/A.tsx', content: '  ' })).toContain(
      'content обязателен',
    );
    expect(
      validateToolCallBeforeExecution('append_file', {
        path: 'src/A.tsx',
        content: 'a'.repeat(MAX_FILE_CHUNK_CHARS + 1),
      }),
    ).toContain(FILE_TOO_LARGE_MARKER);
    expect(
      validateToolCallBeforeExecution('append_file', { path: 'src/A.tsx', content: 'export const a = 1;' }),
    ).toBeNull();
  });
});

describe('isPlaceholderContent', () => {
  it('ловит placeholder и короткие заглушки', () => {
    expect(isPlaceholderContent('placeholder')).toBe(true);
    expect(isPlaceholderContent('  TODO  ')).toBe(true);
    expect(isPlaceholderContent('x')).toBe(true);
    expect(isPlaceholderContent('x'.repeat(MIN_FILE_CONTENT_CHARS - 1))).toBe(true);
  });

  it('пропускает реальный код', () => {
    expect(isPlaceholderContent('export {};')).toBe(false);
    expect(isPlaceholderContent('export const value = 1;')).toBe(false);
    expect(isPlaceholderContent('<div>Hello</div>')).toBe(false);
  });
});

describe('formatToolArgsForLog', () => {
  it('показывает сырой JSON, если он был, и обрезает длинный', () => {
    expect(formatToolArgsForLog({ path: 'src/App.tsx' })).toBe('{"path":"src/App.tsx"}');
    expect(formatToolArgsForLog(undefined, '{"path":"src/A.tsx"')).toBe('{"path":"src/A.tsx"');
    expect(formatToolArgsForLog({ content: 'x'.repeat(50) }, undefined, 20)).toHaveLength(21);
  });
});
