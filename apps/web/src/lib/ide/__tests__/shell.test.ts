import { describe, it, expect } from 'vitest';
import { VirtualFileSystem } from '../vfs';
import { FILE_PAGE_CHARS } from '../file-page';
import { runShellCommand, catTarget, tokenizeCommand, SHELL_COMMANDS } from '../shell';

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

  it('понимает экранирование и кавычки внутри аргумента', () => {
    expect(tokenizeCommand('cat my\\ file.ts')).toEqual(['cat', 'my file.ts']);
    expect(tokenizeCommand('cat "my file.ts"')).toEqual(['cat', 'my file.ts']);
    expect(tokenizeCommand("cat 'my file.ts'")).toEqual(['cat', 'my file.ts']);
    expect(tokenizeCommand('ls "src/app"')).toEqual(['ls', 'src/app']);
  });

  it('не съедает обратный слэш в пути внутри двойных кавычек', () => {
    // `\` в двойных кавычках экранирует только `"` и `\`: путь Windows остаётся путём.
    expect(tokenizeCommand('cat "src\\main.ts"')).toEqual(['cat', 'src\\main.ts']);
    expect(tokenizeCommand('echo "a\\"b"')).toEqual(['echo', 'a"b']);
  });

  it('незакрытая кавычка не роняет разбор', () => {
    expect(tokenizeCommand('cat "package.json')).toEqual(['cat', 'package.json']);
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

  it('различает файл и каталог в ls и cat', () => {
    const vfs = createVfs();

    // Раньше ls файла выглядел как пустой каталог, а cat каталога — как
    // «файл не найден»: агент не понимал, что путь существует, но не тот.
    const lsFile = runShellCommand(vfs, 'ls src/App.tsx');
    expect(lsFile.exitCode).toBe(1);
    expect(lsFile.output).toContain('файл');

    const catDir = runShellCommand(vfs, 'cat src');
    expect(catDir.exitCode).toBe(1);
    expect(catDir.output).toContain('каталог');
  });

  it('mkdir не выдаёт файл за каталог и создаёт вложенные пути', () => {
    const vfs = createVfs();

    const occupied = runShellCommand(vfs, 'mkdir src/App.tsx');
    expect(occupied.exitCode).toBe(1);
    expect(occupied.output).toContain('как файл');

    expect(runShellCommand(vfs, 'mkdir src/deep/nested').exitCode).toBe(0);
    expect(vfs.exists('/src/deep/nested')).toBe(true);
    expect(runShellCommand(vfs, 'ls src/deep').output).toBe('nested');
  });

  it('touch не притворяется, что создал файл поверх каталога', () => {
    const vfs = createVfs();

    const onDir = runShellCommand(vfs, 'touch src');
    expect(onDir.exitCode).toBe(1);
    expect(onDir.output).toContain('каталог');

    expect(runShellCommand(vfs, 'touch package.json').exitCode).toBe(0);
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

  it('видит каталоги с точкой в начале (.github) и не путает их с ./', () => {
    const vfs = createVfs();
    vfs.writeFile('.github/workflows/bot.yml', 'name: bot');

    expect(vfs.exists('/.github/workflows')).toBe(true);
    expect(runShellCommand(vfs, 'ls .github').output).toBe('workflows');
    expect(runShellCommand(vfs, 'ls .github/workflows').output).toBe('bot.yml');
    expect(runShellCommand(vfs, 'ls ./.github/workflows').output).toBe('bot.yml');
    expect(runShellCommand(vfs, 'cat .github/workflows/bot.yml').output).toContain('name: bot');
  });

  it('понимает флаги: ls -la и rm -rf не ищут каталоги /-la и /-rf', () => {
    const vfs = createVfs();
    vfs.writeFile('.github/workflows/bot.yml', 'name: bot');

    const listed = runShellCommand(vfs, 'ls -la .github/workflows');
    expect(listed.exitCode).toBe(0);
    expect(listed.output).toBe('bot.yml');

    // Раньше `rm -rf src/old` падал с «rm: /-rf не найден».
    expect(runShellCommand(vfs, 'rm -rf src/old').exitCode).toBe(1);
    expect(runShellCommand(vfs, 'mkdir -p src/old').exitCode).toBe(0);
    expect(runShellCommand(vfs, 'rm -rf src/old').exitCode).toBe(0);
    expect(vfs.exists('/src/old')).toBe(false);
  });

  it('резолвит . и .. в путях', () => {
    const vfs = createVfs();
    vfs.writeFile('src/app/main.ts', 'export const main = 1;');

    expect(runShellCommand(vfs, 'ls ./src/./app').output).toBe('main.ts');
    expect(runShellCommand(vfs, 'cat src/app/../App.tsx').output).toContain('export default function App');
    expect(runShellCommand(vfs, 'ls ..').output).toContain('src');
  });

  it('ls по нескольким путям отдаёт секции', () => {
    const vfs = createVfs();
    const result = runShellCommand(vfs, 'ls src .github');

    expect(result.exitCode).toBe(1);
    expect(result.output).toContain('/src:\nApp.tsx');
    expect(result.output).toContain('/.github: не найден');
  });

  it('к «не найден» добавляет подсказку с содержимым ближайшего каталога', () => {
    const vfs = createVfs();
    vfs.writeFile('.github/CODEOWNERS', '* @me');

    // Каталога workflows нет, но .github есть: подсказка показывает его содержимое.
    const nested = runShellCommand(vfs, 'ls .github/workflows');
    expect(nested.exitCode).toBe(1);
    expect(nested.output).toContain('ls: /.github/workflows не найден');
    expect(nested.output).toContain('В /.github: CODEOWNERS');

    // Каталога .github нет вовсе: подсказка перечисляет корень проекта.
    const root = runShellCommand(vfs, 'ls docs/api');
    expect(root.exitCode).toBe(1);
    expect(root.output).toContain('В корне:');
    expect(root.output).toContain('package.json');
  });

  it('cat и rm тоже подсказывают, что рядом', () => {
    const vfs = createVfs();

    const missing = runShellCommand(vfs, 'cat src/Nope.tsx');
    expect(missing.exitCode).toBe(1);
    expect(missing.output).toContain('В /src: App.tsx');

    const removed = runShellCommand(vfs, 'rm src/Nope.tsx');
    expect(removed.exitCode).toBe(1);
    expect(removed.output).toContain('В /src: App.tsx');
  });

  it('пайпы, перенаправления и цепочки отклоняются, а не становятся аргументами', () => {
    const vfs = createVfs();

    // Живой прогон: `cat src/app.js | sed -n '40000,41000p'` молча возвращал файл
    // целиком (| и sed уходили в аргументы cat), и модель думала, что получила строки.
    const pipe = runShellCommand(vfs, "cat src/App.tsx | sed -n '40000,41000p'");
    expect(pipe.exitCode).toBe(1);
    expect(pipe.output).toContain('Пайпы');
    expect(pipe.output).toContain('read_file');

    const redirect = runShellCommand(vfs, 'echo hi > src/new.txt');
    expect(redirect.exitCode).toBe(1);
    expect(redirect.output).toContain('Перенаправления');
    expect(vfs.exists('/src/new.txt')).toBe(false);

    const chain = runShellCommand(vfs, 'ls; rm src/App.tsx');
    expect(chain.exitCode).toBe(1);
    expect(chain.output).toContain('одной строке');
    expect(vfs.exists('/src/App.tsx')).toBe(true);

    const multiline = runShellCommand(vfs, 'ls\nrm src/App.tsx');
    expect(multiline.exitCode).toBe(1);
    expect(vfs.exists('/src/App.tsx')).toBe(true);

    // Кавычки — текст, а не синтаксис: `echo "a | b"` работает как раньше.
    expect(runShellCommand(vfs, 'echo "a | b"')).toEqual({ exitCode: 0, output: 'a | b' });
  });

  it('для sed/grep/git подсказывает инструмент вместо голого «не поддерживается»', () => {
    const vfs = createVfs();

    const sed = runShellCommand(vfs, "sed -n '1,5p' src/App.tsx");
    expect(sed.exitCode).toBe(1);
    expect(sed.output).toContain('sed');
    expect(sed.output).toContain('read_file');

    expect(runShellCommand(vfs, 'grep App src/App.tsx').output).toContain('search_code');
    expect(runShellCommand(vfs, 'git push').output).toContain('git_status');

    // Незнакомая команда получает полный список возможностей и доступных команд.
    const unknown = runShellCommand(vfs, 'ffmpeg -i a.mp4');
    expect(unknown.exitCode).toBe(1);
    expect(unknown.output).toContain('пайпы');
    expect(unknown.output).toContain('search_code');
  });

  it('cat сообщает размер файла: короткий файл не спутать с длинным', () => {
    const vfs = createVfs();
    vfs.writeFile('empty.txt', '');

    const result = runShellCommand(vfs, 'cat src/App.tsx');
    expect(result.exitCode).toBe(0);
    expect(result.output).toContain('export default function App');
    expect(result.output).toContain('/src/App.tsx: строк 1, символов');
    expect(result.output).toContain('файл отдан целиком');

    expect(runShellCommand(vfs, 'cat empty.txt').output).toContain('пуст: строк 0, символов 0');
  });

  it('cat режет большой файл и прямо говорит, что вывод обрезан, и с каким offset читать дальше', () => {
    const vfs = createVfs();
    const big = `${'a'.repeat(FILE_PAGE_CHARS)}${'b'.repeat(500)}`;
    vfs.writeFile('src/big.js', big);

    const result = runShellCommand(vfs, 'cat src/big.js');

    expect(result.exitCode).toBe(0);
    expect(result.output).toContain(`показано ${FILE_PAGE_CHARS} из ${big.length} символов`);
    expect(result.output).toContain(`read_file с offset: ${FILE_PAGE_CHARS}`);
    expect(result.output).toContain('вывод cat обрезан');
    expect(result.output).toContain('Не повторяй cat');
    // Хвост файла в вывод не попал — иначе ContextPolicy снова срежет молча.
    expect(result.output).not.toContain('b'.repeat(500));
  });
});

describe('catTarget', () => {
  it('возвращает путь только для cat', () => {
    expect(catTarget('cat src/App.tsx')).toBe('/src/App.tsx');
    expect(catTarget('cat -n src/App.tsx')).toBe('/src/App.tsx');
    expect(catTarget('cat "my file.ts"')).toBe('/my file.ts');
    expect(catTarget('ls src')).toBeNull();
    expect(catTarget('cat')).toBeNull();
    expect(catTarget('echo cat src/App.tsx')).toBeNull();
  });
});
