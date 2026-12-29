import { VirtualFileSystem } from './vfs';
import type { BuildResult } from './build-result';
import {
  createHtmlPreviewHtml,
  createPreviewHtml,
  createPythonPreviewHtml,
  createStylePreviewHtml,
} from './runtime';
import { detectPreviewEntry, previewUnavailableMessage } from './preview-entry';
import { PreviewCache, previewCacheKey } from './preview-cache';
import {
  buildCallGraph,
  buildDependencyGraph,
  formatCallGraph,
  formatDependencyGraph,
  formatImpact,
  impactAnalysis as analyzeImpact,
  type GraphFile,
} from './graph';
import { runShellCommand } from './shell';
import {
  GitEngine,
  type GitBranchInfo,
  type GitCommitInfo,
  type GitFileStatus,
} from './git-engine';
import { SymbolIndex, formatSymbolMatches, isIndexableFile, type CodeSymbol } from './index/symbols';
import { parseFileSymbolsOffThread } from './workers/symbols';
import { bundleSources, type WasmSourceFile } from './workers/protocol';
import { compileProjectInWorker, WasmWorkerError } from './workers/client';
import { PREVIEW_READY_POLL_MS, PREVIEW_READY_TIMEOUT_MS } from './browser/protocol';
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
  /**
   * Открывает панель предпросмотра по требованию инструмента. Возвращает
   * `false`, если собрать предпросмотр не удалось — тогда ждать нечего.
   */
  private previewOpener: (() => Promise<boolean>) | null = null;
  /** Последний собранный HTML: UI показывает его без повторной сборки. */
  private lastPreviewHtml: string | null = null;
  /**
   * Кэш предпросмотра по отпечатку файлов: пока исходники не менялись, сборка
   * не запускается заново — ни агентом, ни кнопкой «пересобрать».
   */
  private previewCache = new PreviewCache();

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

  /** Переименование остаётся операцией редактора: агенту оно не выдаётся. */
  async renameFile(from: string, to: string): Promise<CommandResult> {
    const source = from.replace(/^\/+/, '');
    const target = to.replace(/^\/+/, '').trim();
    if (!target) return { exitCode: 1, output: 'Пустое имя файла.' };
    if (!this.vfs.rename(source, target)) {
      return { exitCode: 1, output: `Не удалось переименовать ${source} в ${target}.` };
    }
    return { exitCode: 0, output: `Файл ${source} переименован в ${target}.` };
  }

  async deleteFile(path: string): Promise<CommandResult> {
    const clean = path.replace(/^\/+/, '');
    if (!this.vfs.remove(clean)) {
      return { exitCode: 1, output: `Не удалось удалить ${clean}.` };
    }
    return { exitCode: 0, output: `Файл ${clean} удалён.` };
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
      const files = this.getAllFiles();
      const entry = detectPreviewEntry(files);
      if (!entry) {
        throw new Error('Не найдена точка входа: main.tsx, index.html, styles.css или main.py.');
      }

      if (entry.kind === 'native') {
        throw new Error(previewUnavailableMessage(entry));
      }

      // Файлы читаются один раз: из них же считается отпечаток для кэша.
      const all = files.map((path) => ({ path, content: this.readFileSync(path) ?? '' }));
      // В сборку идут только исходники, которые esbuild умеет читать: README и
      // `.github` не должны сбрасывать кэш бандла. Остальным видам предпросмотра
      // нужны все файлы (HTML инлайнит локальные ассеты).
      const sources: WasmSourceFile[] =
        entry.kind === 'bundle' ? bundleSources(all) : all;
      const cacheKey = previewCacheKey({
        kind: entry.kind,
        entry: entry.path,
        files: entry.kind === 'bundle' ? sources : all,
      });

      const cached = this.previewCache.get(cacheKey);
      if (cached) {
        this.updateStatus({ isRunning: true, error: null });
        this.lastPreviewHtml = cached;
        return cached;
      }

      const page = await this.buildPreview(entry, all, sources);
      this.previewCache.set(cacheKey, page);
      this.updateStatus({ isRunning: true, error: null });
      this.lastPreviewHtml = page;
      return page;
    } catch (error: unknown) {
      this.updateStatus({ error: toMessage(error) });
      return null;
    }
  }

  /** Сборка конкретного вида предпросмотра: HTML, CSS, Python или бандл esbuild. */
  private async buildPreview(
    entry: NonNullable<ReturnType<typeof detectPreviewEntry>>,
    all: readonly WasmSourceFile[],
    sources: readonly WasmSourceFile[],
  ): Promise<string> {
    if (entry.kind === 'html') {
      const html = Object.fromEntries(all.map((file) => [file.path, file.content]));
      return createHtmlPreviewHtml(entry.path, html[entry.path] ?? '', html);
    }

    const entryContent = all.find((file) => file.path === entry.path)?.content ?? '';

    if (entry.kind === 'style') return createStylePreviewHtml(entryContent);
    if (entry.kind === 'python') return createPythonPreviewHtml(entryContent, entry.path);

    const compiled = await this.compile([...sources], entry.path);
    return createPreviewHtml(compiled.js, compiled.css);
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
  private async ensureSymbolIndex(): Promise<SymbolIndex> {
    this.symbolIndex ??= new SymbolIndex(parseFileSymbolsOffThread);

    const files = this.getAllFiles()
      .filter(isIndexableFile)
      .map((path) => ({ path, content: this.readFileSync(path) ?? '' }));

    await this.symbolIndex.update(files);
    return this.symbolIndex;
  }

  async findSymbol(query: string): Promise<string> {
    const clean = query.trim();
    if (clean.length < 2) return 'Ошибка: запрос слишком короткий — нужно минимум 2 символа.';

    const index = await this.ensureSymbolIndex();
    return formatSymbolMatches(clean, index.search(clean), index.filesCount);
  }

  /** Точки объявления для F12 и перехода из поиска — без форматирования в текст. */
  async findSymbols(query: string): Promise<CodeSymbol[]> {
    const clean = query.trim();
    if (clean.length < 2) return [];

    const index = await this.ensureSymbolIndex();
    return index.search(clean);
  }

  /** Исходники для графа: те же файлы VFS, без служебных каталогов. */
  private graphFiles(): GraphFile[] {
    return this.getAllFiles()
      .filter((path) => !path.startsWith('.git/') && !path.startsWith('node_modules/'))
      .map((path) => ({ path, content: this.readFileSync(path) ?? '' }));
  }

  /** Граф импортов для агента и вкладки «Граф». */
  async dependencyGraph(): Promise<string> {
    return formatDependencyGraph(buildDependencyGraph(this.graphFiles()));
  }

  async callGraph(): Promise<string> {
    return formatCallGraph(buildCallGraph(this.graphFiles()));
  }

  async impactAnalysis(path: string): Promise<string> {
    return formatImpact(analyzeImpact(this.graphFiles(), path));
  }

  /** Регистрация моста к предпросмотру: `null` — предпросмотр закрыт. */
  setDomProbe(probe: ((device?: 'desktop' | 'mobile') => Promise<string | null>) | null): void {
    this.domProbe = probe;
  }

  /** Открытие панели предпросмотра инструментом `browser_snapshot`. */
  setPreviewOpener(opener: (() => Promise<boolean>) | null): void {
    this.previewOpener = opener;
  }

  /** HTML последней успешной сборки — чтобы не собирать проект дважды. */
  getLastPreviewHtml(): string | null {
    return this.lastPreviewHtml;
  }

  /**
   * Сжатый DOM предпросмотра; `null` — моста нет, смотреть нечего.
   *
   * Агент часто вызывает `start_preview` и `browser_snapshot` подряд, а панель
   * предпросмотра в этот момент может быть закрыта или iframe ещё грузится.
   * Поэтому инструмент сам просит воркспейс открыть панель и ждёт мост
   * ограниченное время: иначе модель получает «предпросмотр не открыт» и
   * тратит лишние раунды на повторные попытки.
   */
  async domSnapshot(device?: 'desktop' | 'mobile'): Promise<string | null> {
    const deadline = Date.now() + PREVIEW_READY_TIMEOUT_MS;
    let askedToOpen = false;

    for (;;) {
      if (this.domProbe) {
        try {
          const snapshot = await this.domProbe(device);
          if (snapshot) return snapshot;
        } catch {
          // Мост мог пересоздаваться: ниже подождём и попробуем снова.
        }
      }

      if (!askedToOpen) {
        if (!this.previewOpener) return null;
        askedToOpen = true;
        try {
          const opened = await this.previewOpener();
          if (!opened) return null;
        } catch {
          return null;
        }
        continue;
      }

      if (Date.now() >= deadline) return null;
      await new Promise<void>((resolve) => setTimeout(resolve, PREVIEW_READY_POLL_MS));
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