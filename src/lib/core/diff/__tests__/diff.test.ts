import { describe, it, expect } from 'vitest';
import { parseAIResponse } from '../parser';
import {
  applyPatch,
  countSearchLines,
  validateSearchSize,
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

describe('валидация размера SEARCH', () => {
  const lines = (count: number) => Array.from({ length: count }, (_, index) => `line ${index + 1}`);

  it('пропускает минимальный блок и ровно 20 строк', () => {
    const twenty = lines(20);
    const patch = { search: twenty.join('\n'), replace: 'short', explanation: '' };

    expect(countSearchLines(patch.search)).toBe(20);
    expect(validateSearchSize(patch.search)).toBeNull();
    expect(applyPatch(twenty.join('\n'), patch)).toBe('short');
  });

  it('отклоняет 21 строку с кодом search_too_large и называет файл', () => {
    const oversized = lines(21).join('\n');
    const patch = {
      search: oversized,
      replace: 'short',
      explanation: '',
      filePath: 'src/App.tsx',
    };

    expect(validateSearchSize(oversized, patch.filePath)).toContain('search_too_large');
    expect(() => applyPatch(oversized, patch)).toThrow(/search_too_large/);
    expect(() => applyPatch(oversized, patch)).toThrow(/src\/App\.tsx/);
    expect(() => applyPatch(oversized, patch)).toThrow(/21 строк/);
  });

  it('не считает пустой SEARCH и учитывает CRLF', () => {
    expect(validateSearchSize('')).toBeNull();
    expect(countSearchLines(lines(21).join('\r\n'))).toBe(21);
    expect(validateSearchSize(lines(21).join('\r\n'))).toContain('search_too_large');
  });
});
