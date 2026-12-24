import { describe, it, expect } from 'vitest';
import { parseAIResponse } from '../parser';
import {
  applyPatch,
  countSearchLines,
  findPatchRange,
} from '../applier';

describe('Diff System', () => {
  it('парсит и применяет патч', () => {
    const rawResponse = `
Вот исправление ошибки:
\`\`\`patch
<<<<<<< SEARCH
const a = 1;
=======
const a = 2;
>>>>>>> REPLACE
\`\`\`
    `;

    const parsed = parseAIResponse(rawResponse);
    expect(parsed.patches).toHaveLength(1);
    expect(parsed.text).toContain('Вот исправление ошибки:');
    expect(parsed.patches[0].filePath).toBeUndefined();

    const newSource = applyPatch('const a = 1;', parsed.patches[0]);
    expect(newSource).toBe('const a = 2;');
  });

  it('берёт путь к файлу из строки перед блоком (формат Cline)', () => {
    const rawResponse = `Обновил счётчик.

src/App.tsx
\`\`\`tsx
<<<<<<< SEARCH
const [count, setCount] = useState(0);
=======
const [count, setCount] = useState(1);
>>>>>>> REPLACE
\`\`\`
Готово.`;

    const parsed = parseAIResponse(rawResponse);

    expect(parsed.patches).toHaveLength(1);
    expect(parsed.patches[0].filePath).toBe('src/App.tsx');
    // Из текста уходит и блок, и обвязка (путь + забор), иначе в чате остаётся мусор.
    expect(parsed.text).toBe('Обновил счётчик.\n\nГотово.');
  });

  it('привязывает несколько патчей к разным файлам в одном ответе', () => {
    const rawResponse = `**src/App.tsx**
<<<<<<< SEARCH
<h1>Старое</h1>
=======
<h1>Новое</h1>
>>>>>>> REPLACE

lib/db.ts
<<<<<<< SEARCH
export const db = null;
=======
export const db = connect();
>>>>>>> REPLACE`;

    const parsed = parseAIResponse(rawResponse);

    expect(parsed.patches.map((patch) => patch.filePath)).toEqual(['src/App.tsx', 'lib/db.ts']);
  });

  it('переваривает CRLF и нормализует путь', () => {
    const rawResponse = [
      'src\\components\\Button.tsx',
      '<<<<<<< SEARCH',
      'const size = 1;',
      '=======',
      'const size = 2;',
      '>>>>>>> REPLACE',
    ].join('\r\n');

    const parsed = parseAIResponse(rawResponse);

    expect(parsed.patches).toHaveLength(1);
    expect(parsed.patches[0].filePath).toBe('src/components/Button.tsx');
    expect(parsed.text).toBe('');
  });
});

describe('applyPatch', () => {
  it('находит блок с другими отступами, сохраняя отступ исходника', () => {
    const source = ['function App() {', '    return 1;', '}'].join('\n');
    const patch = { search: 'return 1;', replace: 'return 2;', explanation: '' };

    // Точное совпадение есть — отступ сохраняется сам собой.
    expect(applyPatch(source, patch)).toBe(['function App() {', '    return 2;', '}'].join('\n'));

    const loose = { search: '  return 1;  ', replace: 'return 3;', explanation: '' };
    expect(applyPatch(source, loose)).toContain('return 3;');
  });

  it('сообщает, в каком файле не найден SEARCH-блок', () => {
    const patch = { search: 'nope', replace: 'yes', explanation: '', filePath: 'src/App.tsx' };

    expect(() => applyPatch('const a = 1;', patch)).toThrow(/src\/App\.tsx/);
  });
});

describe('размер SEARCH как у Cline: без жёсткого лимита строк', () => {
  const lines = (count: number) => Array.from({ length: count }, (_, index) => `line ${index + 1}`);

  it('применяет большой блок, если он точно есть в файле', () => {
    const fifty = lines(50);
    const patch = { search: fifty.join('\n'), replace: 'short', explanation: '' };

    expect(countSearchLines(patch.search)).toBe(50);
    expect(findPatchRange(fifty.join('\n'), patch.search)).toEqual({ start: 0, end: fifty.join('\n').length });
    expect(applyPatch(fifty.join('\n'), patch)).toBe('short');
  });

  it('применяет большой блок с другими отступами и не называет файл при успехе', () => {
    const source = lines(30).map((line) => `    ${line}`).join('\n');
    const search = lines(30).join('\n');
    const patch = { search, replace: 'ok', explanation: '', filePath: 'src/App.tsx' };

    expect(applyPatch(source, patch)).toBe('    ok');
  });

  it('сообщает файл, если большого блока нет в исходнике', () => {
    const missing = lines(25).join('\n');
    const patch = { search: missing, replace: 'short', explanation: '', filePath: 'src/App.tsx' };

    expect(() => applyPatch('line 1', patch)).toThrow(/src\/App\.tsx/);
  });

  it('считает строки с CRLF, но не отклоняет их по размеру', () => {
    expect(countSearchLines(lines(21).join('\r\n'))).toBe(21);
    expect(applyPatch(lines(21).join('\r\n'), { search: lines(21).join('\n'), replace: 'x', explanation: '' })).toBe('x');
  });
});
