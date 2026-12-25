import { describe, expect, it } from 'vitest';

import {
  MIN_FILE_CONTENT_CHARS,
  formatToolArgsForLog,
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
