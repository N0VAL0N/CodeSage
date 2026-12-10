import { VirtualFileSystem } from './vfs';
import { buildProject, initCompiler } from './compiler';
import { createPreviewHtml } from './runtime';
import { runShellCommand } from './shell';
import type { IdeStatus, CommandResult } from './types';

function toMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class CodeSageEngine {
  private vfs: VirtualFileSystem;
  private status: IdeStatus = { isReady: false, isRunning: false, error: null };
  private onStatusChange: (status: IdeStatus) => void;

  constructor(onStatusChange: (status: IdeStatus) => void) {
    this.onStatusChange = onStatusChange;
    this.vfs = new VirtualFileSystem();
  }

  private updateStatus(partial: Partial<IdeStatus>) {
    this.status = { ...this.status, ...partial };
    this.onStatusChange(this.status);
  }

  async init(): Promise<void> {
    try {
      await initCompiler();
      this.updateStatus({ isReady: true });
    } catch (error: unknown) {
      this.updateStatus({ error: toMessage(error) });
    }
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
          if (item.includes('.') || item === 'package.json') {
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
      const possiblePaths = ['src/main.tsx', 'main.tsx', 'src/App.tsx', 'App.tsx'];
      let entryFile = '';

      for (const path of possiblePaths) {
        if (this.vfs.readFile(path)) { entryFile = path; break; }
      }

      if (!entryFile) throw new Error('Не найден main.tsx или App.tsx.');

      // Вызываем полноценный сборщик
      const compiled = await buildProject(this.vfs, entryFile);
      const html = createPreviewHtml(compiled);
      this.updateStatus({ isRunning: true });
      return html;
    } catch (error: unknown) {
      this.updateStatus({ error: toMessage(error) });
      return null;
    }
  }

  getStatus() { return this.status; }
}