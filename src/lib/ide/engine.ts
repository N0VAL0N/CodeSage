import { VirtualFileSystem } from './vfs';
import type { BuildResult } from './build-result';
import { createPreviewHtml } from './runtime';
import { runShellCommand } from './shell';
import {
  GitEngine,
  type GitBranchInfo,
  type GitCommitInfo,
  type GitFileStatus,
} from './git-engine';
import { SymbolIndex, formatSymbolMatches, isIndexableFile } from './index/symbols';
import { parseFileSymbolsOffThread } from './workers/symbols';
import { bundleSources, type WasmSourceFile } from './workers/protocol';
import { compileProjectInWorker, WasmWorkerError } from './workers/client';
import type { IdeStatus, CommandResult } from './types';

export type { GitBranchInfo, GitCommitInfo, GitFileStatus };

function toMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const STATUS_MARK: Record<'added' | 'modified' | 'deleted', string> = {
  added: 'A',
  modified: 'M',
  deleted: 'D',
};

export class CodeSageEngine {
  private vfs: VirtualFileSystem;
  private status: IdeStatus = { isReady: false, isRunning: false, error: null };
  private onStatusChange: (status: IdeStatus) => void;
  private gitEngine: GitEngine | null = null;
  /** Кэш символов по содержимому файлов: переживает правки одного файла. */
  private symbolIndex: SymbolIndex | null = null;
  /**
   * Мост к живому предпросмотру. Движок про iframe ничего не знает: пробу
   * регистрирует воркспейс, когда предпросмотр открыт. Без пробы инструмент
   * честно отвечает, что смотреть нечего.
   */
  private domProbe: ((device?: 'desktop' | 'mobile') => Promise<string | null>) | null = null;

  constructor(onStatusChange: (status: IdeStatus) => void) {
    this.onStatusChange = onStatusChange;
    this.vfs = new VirtualFileSystem();
  }

  private updateStatus(partial: Partial<IdeStatus>) {
    this.status = { ...this.status, ...partial };
    this.onStatusChange(this.status);
  }

  async init(): Promise<void> {
    // Никакого wasm на старте: воркер загрузит esbuild при первом предпросмотре,
    // а дерево файлов и терминал доступны сразу.
    this.updateStatus({ isReady: true });
  }

  async writeFile(path: string, content: string): Promise<CommandResult> {
    try {
      const cleanPath = path.startsWith('/') ? path.slice(1) : path;
      this.vfs.writeFile(cleanPath, content);
      return { exitCode: 0, output: `Файл ${path} создан.` };
    } catch (error: unknown) {
      return { exitCode: 1, output: toMessage(error) };
    }
  }

  async readFile(path: string): Promise<string | null> {
    const cleanPath = path.startsWith('/') ? path.slice(1) : path;
    return this.vfs.readFile(cleanPath);
  }

  readFileSync(path: string): string | null {
    const cleanPath = path.startsWith('/') ? path.slice(1) : path;
    return this.vfs.readFile(cleanPath);
  }

  /**
   * Исполняет команду в мини-терминале над виртуальной ФС.
   * Реальный shell не запускается: агент видит только проект в памяти.
   */
  async runCommand(command: string): Promise<CommandResult> {
    try {
      return runShellCommand(this.vfs, command);
    } catch (error: unknown) {
      return { exitCode: 1, output: toMessage(error) };
    }
  }

  getAllFiles(): string[] {
    const files: string[] = [];
    const walk = (dir: string) => {
      try {
        const list = this.vfs.ls(dir);
        for (const item of list) {
          const fullPath = dir === '/' ? `/${item}` : `${dir}/${item}`;
          // Именно isFile: каталоги вроде .git и node_modules содержат точку,
          // и проверка «есть ли точка в имени» выдавала их за файлы.
          if (this.vfs.isFile(fullPath)) {
            files.push(fullPath.replace(/^\//, ''));
          } else {
            walk(fullPath);
          }
        }
      } catch {
        // каталог может быть недоступен — пропускаем
      }
    };
    walk('/');
    return files;
  }

  async getPreviewHtml(): Promise<string | null> {
    this.updateStatus({ isRunning: false, error: null });
    try {
      // Шаблоны без React стартуют с main.ts/main.js: детектор не должен
      // отправлять пользователя искать «App.tsx», которого в проекте нет.
      const possiblePaths = [
        'src/main.tsx',
        'main.tsx',
        'src/main.ts',
        'main.ts',
        'src/main.js',
        'main.js',
        'src/App.tsx',
        'App.tsx',
      ];
      let entryFile = '';

      for (const path of possiblePaths) {
        if (this.vfs.readFile(path)) { entryFile = path; break; }
      }

      if (!entryFile) {
        // Нативные шаблоны (Rust/Go/Python/C++) анализируются и редактируются,
        // но не исполняются в браузере. Честная ошибка лучше «Не найден App.tsx».
        const nativeEntry = [
          'src/main.rs',
          'main.rs',
          'src/main.go',
          'main.go',
          'src/main.py',
          'main.py',
          'src/main.c',
          'main.c',
          'src/main.cpp',
          'main.cpp',
        ].find((path) => this.vfs.readFile(path));

        if (nativeEntry) {
          throw new Error(
            `Предпросмотр собирает только JS/TS и React. ${nativeEntry} можно редактировать и анализировать, но запускать — вне CodeSage.`,
          );
        }

        throw new Error('Не найден main.tsx, main.ts, main.js или App.tsx.');
      }

      // В воркер уходят только исходники, которые esbuild умеет читать: memfs
      // и `.git` остаются в главном потоке.
      const sources: WasmSourceFile[] = bundleSources(
        this.getAllFiles().map((path) => ({ path, content: this.readFileSync(path) ?? '' })),
      );
      const compiled = await this.compile(sources, entryFile);
      const html = createPreviewHtml(compiled.js, compiled.css);
      this.updateStatus({ isRunning: true });
      return html;
    } catch (error: unknown) {
      this.updateStatus({ error: toMessage(error) });
      return null;
    }
  }

  /**
   * Сборка в wasm-воркере; при недоступности Worker API — старый путь в главном
   * потоке. Ошибку кода пользователя не повторяем: она будет той же.
   */
  private async compile(sources: WasmSourceFile[], entryFile: string): Promise<BuildResult> {
    try {
      return await compileProjectInWorker(sources, entryFile);
    } catch (error: unknown) {
      if (error instanceof WasmWorkerError && error.kind === 'build') throw error;

      console.warn('[IDE] wasm-воркер недоступен, собираю в главном потоке:', error);
      const { buildProject } = await import('./compiler');
      return buildProject(this.vfs, entryFile);
    }
  }

  getStatus() { return this.status; }

  /**
   * Индекс символов: строится один раз и обновляется по содержимому файлов.
   * `find_symbol` не ходит в сеть и не тратит токены — модель получает адрес
   * объявления вместо чтения файлов наугад.
   */
  async findSymbol(query: string): Promise<string> {
    const clean = query.trim();
    if (clean.length < 2) return 'Ошибка: запрос слишком короткий — нужно минимум 2 символа.';

    this.symbolIndex ??= new SymbolIndex(parseFileSymbolsOffThread);

    const files = this.getAllFiles()
      .filter(isIndexableFile)
      .map((path) => ({ path, content: this.readFileSync(path) ?? '' }));

    await this.symbolIndex.update(files);

    return formatSymbolMatches(clean, this.symbolIndex.search(clean), this.symbolIndex.filesCount);
  }

  /** Регистрация моста к предпросмотру: `null` — предпросмотр закрыт. */
  setDomProbe(probe: ((device?: 'desktop' | 'mobile') => Promise<string | null>) | null): void {
    this.domProbe = probe;
  }

  /** Сжатый DOM предпросмотра; `null` — моста нет, смотреть нечего. */
  async domSnapshot(device?: 'desktop' | 'mobile'): Promise<string | null> {
    if (!this.domProbe) return null;
    try {
      return await this.domProbe(device);
    } catch {
      return null;
    }
  }

  /** Git поверх той же memfs: настоящие коммиты, а не заглушка. */
  private getGit(): GitEngine {
    this.gitEngine ??= new GitEngine(this.vfs);
    return this.gitEngine;
  }

  async gitInit(): Promise<CommandResult> {
    const result = await this.getGit().init();
    return { exitCode: result.ok ? 0 : 1, output: result.message };
  }

  async gitStatus(): Promise<CommandResult> {
    const changes = await this.getGit().status();
    if (changes.length === 0) {
      return { exitCode: 0, output: 'Рабочий каталог чист (или репозиторий ещё не создан).' };
    }

    const lines = changes.map((change) => `${STATUS_MARK[change.state]} ${change.path}`);
    return { exitCode: 0, output: `Изменения (${changes.length}):\n${lines.join('\n')}` };
  }

  async gitCommit(message: string): Promise<CommandResult> {
    const result = await this.getGit().commit(message);
    return { exitCode: result.ok ? 0 : 1, output: result.message };
  }

  /** Авточекпоинт перед правками: коммитит грязное состояние или возвращает HEAD. */
  async gitCheckpoint(message: string): Promise<CommandResult> {
    const result = await this.getGit().ensureCheckpoint(message);
    return { exitCode: result.ok ? 0 : 1, output: result.message };
  }

  /** Откат рабочего дерева к коммиту; HEAD и история не переписываются. */
  async gitRestore(oid: string): Promise<CommandResult> {
    const result = await this.getGit().restore(oid);
    return { exitCode: result.ok ? 0 : 1, output: result.message };
  }

  async gitLog(depth = 10): Promise<CommandResult> {
    const commits = await this.getGit().log(depth);
    if (commits.length === 0) return { exitCode: 0, output: 'История пуста.' };

    const lines = commits.map((commit) => `${commit.shortOid} ${commit.message}`);
    return { exitCode: 0, output: lines.join('\n') };
  }

  /** Структурированные данные для панели «История»: текст в лог — не единственный вывод. */
  async gitChanges(): Promise<GitFileStatus[]> {
    return this.getGit().status();
  }

  async gitCommits(depth = 10): Promise<GitCommitInfo[]> {
    return this.getGit().log(depth);
  }

  /** Ветки локального репозитория песочницы: для панели «Редактор» в минимализме. */
  async gitBranches(): Promise<GitBranchInfo> {
    return this.getGit().branches();
  }

  async gitCreateBranch(name: string): Promise<CommandResult> {
    const result = await this.getGit().createBranch(name);
    return { exitCode: result.ok ? 0 : 1, output: result.message };
  }

  async gitCheckoutBranch(name: string): Promise<CommandResult> {
    const result = await this.getGit().checkoutBranch(name);
    return { exitCode: result.ok ? 0 : 1, output: result.message };
  }

}