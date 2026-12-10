import { describe, it, expect } from 'vitest';
import { VirtualFileSystem } from '../vfs';
import { runShellCommand, tokenizeCommand, SHELL_COMMANDS } from '../shell';

function createVfs() {
  const vfs = new VirtualFileSystem();
  vfs.writeFile('src/App.tsx', 'export default function App() { return null; }');
  vfs.writeFile('package.json', '{"name":"demo"}');
  return vfs;
}

describe('tokenizeCommand', () => {
  it('разбивает команду по пробелам', () => {
    expect(tokenizeCommand('ls src')).toEqual(['ls', 'src']);
  });

  it('поддерживает кавычки и лишние пробелы', () => {
    expect(tokenizeCommand('cat   "src/App.tsx" ')).toEqual(['cat', 'src/App.tsx']);
  });

  it('возвращает пустой массив для пустой строки', () => {
    expect(tokenizeCommand('   ')).toEqual([]);
  });
});

describe('runShellCommand', () => {
  it('pwd и ls работают поверх виртуальной ФС', () => {
    const vfs = createVfs();

    expect(runShellCommand(vfs, 'pwd').output).toBe('/');
    expect(runShellCommand(vfs, 'ls').output).toContain('src');
    expect(runShellCommand(vfs, 'ls src').output).toBe('App.tsx');
  });

  it('cat отдаёт содержимое файла и ругается на отсутствующий', () => {
    const vfs = createVfs();

    expect(runShellCommand(vfs, 'cat src/App.tsx').output).toContain('export default function App');
    const missing = runShellCommand(vfs, 'cat src/Nope.tsx');
    expect(missing.exitCode).toBe(1);
    expect(missing.output).toContain('не найден');
  });

  it('touch и rm создают и удаляют файл', () => {
    const vfs = createVfs();

    expect(runShellCommand(vfs, 'touch src/new.ts').exitCode).toBe(0);
    expect(vfs.exists('/src/new.ts')).toBe(true);

    expect(runShellCommand(vfs, 'rm src/new.ts').exitCode).toBe(0);
    expect(vfs.exists('/src/new.ts')).toBe(false);
  });

  it('rm не удаляет корень', () => {
    const vfs = createVfs();
    expect(runShellCommand(vfs, 'rm /').exitCode).toBe(1);
  });

  it('npm не запускает установку, а объясняет про esm.sh', () => {
    const vfs = createVfs();
    const result = runShellCommand(vfs, 'npm install react');

    expect(result.exitCode).toBe(0);
    expect(result.output).toContain('esm.sh');
  });

  it('неизвестная команда возвращает код 1 и список доступных', () => {
    const vfs = createVfs();
    const result = runShellCommand(vfs, 'sudo rm -rf /');

    expect(result.exitCode).toBe(1);
    expect(result.output).toContain(SHELL_COMMANDS[0]);
  });
});
