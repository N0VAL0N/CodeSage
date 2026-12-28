import { describe, it, expect } from 'vitest';
import { SHELL_COMMANDS } from '../../shell';
import { TERMINAL_TOOL_DESCRIPTION, terminalTools } from '../terminal';

describe('run_terminal_command: описание для модели', () => {
  const description = terminalTools[0].function.description;

  it('перечисляет ровно те команды, которые исполняет мини-терминал', () => {
    // Список в промпте и список в рантайме — один источник, иначе модель зовёт
    // то, чего нет: так в живом прогоне появился `sed` с пайпом.
    expect(description).toBe(TERMINAL_TOOL_DESCRIPTION);
    expect(description).toContain(SHELL_COMMANDS.join(', '));
  });

  it('прямо говорит про пайпы и про замену sed/grep инструментами', () => {
    expect(description).toContain('пайпы');
    expect(description).toContain('sed');
    expect(description).toContain('read_file');
    expect(description).toContain('search_code');
  });

  it('предупреждает, что файл отдаётся целиком, без среза по строкам', () => {
    expect(description).toContain('файл целиком');
    expect(description).toContain('постраничного чтения нет');
    expect(description).toContain('Размер файла');
  });
});
