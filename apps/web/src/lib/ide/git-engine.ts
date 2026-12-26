import type { TreeEntry } from 'isomorphic-git';

import { filesLabel } from '@/lib/client/plural';
import type { VirtualFileSystem } from './vfs';

/**
 * Настоящий git в песочнице: isomorphic-git работает поверх memfs, поэтому
 * ветки, индексы и объекты коммитов живут в том же виртуальном диске, что и код.
 *
 * Сеть (clone/push/fetch) сознательно не подключена: токен пользователя не должен
 * уезжать из браузера в чужой репозиторий. Локальные init/add/commit/log — работают.
 */

type GitApi = typeof import('isomorphic-git');
type GitFs = Parameters<GitApi['init']>[0]['fs'];

const REPO_DIR = '/';
const AUTHOR = { name: 'CodeSage Agent', email: 'agent@codesage.local' };

/** Служебные и сборочные каталоги в коммиты не попадают. */
const IGNORED_PREFIXES = ['node_modules/', 'dist/', '.next/', 'public/wasm/', 'public/esbuild/'];

export interface GitFileStatus {
  path: string;
  state: 'added' | 'modified' | 'deleted';
  /** Время последнего изменения файла в VFS (мс): для списка «Недавние изменения». */
  modifiedAt?: number;
}

export interface GitCommitInfo {
  oid: string;
  shortOid: string;
  message: string;
  author: string;
  timestamp: number;
}

export interface GitCommitResult {
  ok: boolean;
  message: string;
  oid?: string;
  files?: string[];
  /** true — создан новый коммит; false — состояние уже было зафиксировано. */
  created?: boolean;
}

export interface GitBranchInfo {
  current: string;
  branches: string[];
}

const BRANCH_NAME = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,79}$/;

function cleanBranchName(raw: string): string | null {
  const name = raw.trim().replace(/^refs\/heads\//, '');
  if (!name || !BRANCH_NAME.test(name)) return null;
  if (name.includes('..') || name.endsWith('.') || name.endsWith('/') || name.endsWith('.lock')) {
    return null;
  }
  return name;
}

function isTrackable(path: string): boolean {
  if (!path || path.startsWith('.git/')) return false;
  return !IGNORED_PREFIXES.some((prefix) => path.startsWith(prefix));
}

function toMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

let gitModule: Promise<GitApi> | null = null;

/** isomorphic-git тяжелее самого редактора — грузим его только при первом git-вызове. */
function loadGit(): Promise<GitApi> {
  gitModule ??= import('isomorphic-git').then(
    (module) =>
      (module as unknown as { default?: GitApi }).default ?? (module as unknown as GitApi),
  );
  return gitModule;
}

export class GitEngine {
  private repoReady = false;

  constructor(private readonly vfs: VirtualFileSystem) {}

  private async api(): Promise<{ git: GitApi; fs: GitFs }> {
    const git = await loadGit();
    return { git, fs: this.vfs.fsPromises as unknown as GitFs };
  }

  /**
   * init идемпотентен: на существующем репозитории isomorphic-git ничего не ломает,
   * но повторять запись config на каждый вызов незачем — кэшируем на инстанс.
   */
  private async ensureRepo(): Promise<{ git: GitApi; fs: GitFs }> {
    const api = await this.api();
    if (!this.repoReady) {
      await api.git.init({ fs: api.fs, dir: REPO_DIR, defaultBranch: 'main' });
      this.repoReady = true;
    }
    return api;
  }

  async init(): Promise<GitCommitResult> {
    try {
      const { git, fs } = await this.api();
      await git.init({ fs, dir: REPO_DIR, defaultBranch: 'main' });
      this.repoReady = true;
      return { ok: true, message: 'Репозиторий инициализирован (ветка main)' };
    } catch (error: unknown) {
      return { ok: false, message: `Не удалось инициализировать git: ${toMessage(error)}` };
    }
  }

  async status(): Promise<GitFileStatus[]> {
    try {
      const { git, fs } = await this.ensureRepo();
      const matrix = await git.statusMatrix({ fs, dir: REPO_DIR });
      const changes: GitFileStatus[] = [];

      for (const [filepath, headStatus, workdirStatus] of matrix) {
        if (!isTrackable(filepath)) continue;
        // 1/1 — файл в HEAD и в рабочем каталоге одинаков; 0/0 — его нет нигде.
        if (headStatus === workdirStatus) continue;

        let modifiedAt: number | undefined;
        if (workdirStatus !== 0) {
          try {
            const stat = await this.vfs.fsPromises.stat(`/${filepath}`);
            const mtime = Number(stat.mtimeMs);
            if (Number.isFinite(mtime)) modifiedAt = Math.round(mtime);
          } catch {
            // Удалённый или недоступный файл: время просто не показываем.
          }
        }

        changes.push({
          path: filepath,
          state: workdirStatus === 0 ? 'deleted' : headStatus === 0 ? 'added' : 'modified',
          ...(modifiedAt ? { modifiedAt } : {}),
        });
      }

      return changes;
    } catch {
      return [];
    }
  }

  async commit(message: string): Promise<GitCommitResult> {
    const clean = message.trim();
    if (!clean) return { ok: false, message: 'Коммит без сообщения невозможен' };

    try {
      const { git, fs } = await this.ensureRepo();
      const changes = await this.status();

      if (changes.length === 0) {
        return { ok: false, message: 'Нет изменений для коммита' };
      }

      for (const change of changes) {
        if (change.state === 'deleted') {
          await git.remove({ fs, dir: REPO_DIR, filepath: change.path });
        } else {
          await git.add({ fs, dir: REPO_DIR, filepath: change.path });
        }
      }

      const oid = await git.commit({ fs, dir: REPO_DIR, message: clean, author: AUTHOR });

      return {
        ok: true,
        message: `Коммит ${oid.slice(0, 7)}: ${filesLabel(changes.length)}`,
        oid,
        files: changes.map((change) => change.path),
      };
    } catch (error: unknown) {
      return { ok: false, message: `Коммит не создан: ${toMessage(error)}` };
    }
  }

  async log(depth = 10): Promise<GitCommitInfo[]> {
    try {
      const { git, fs } = await this.ensureRepo();
      const commits = await git.log({ fs, dir: REPO_DIR, depth });

      return commits.map((entry) => ({
        oid: entry.oid,
        shortOid: entry.oid.slice(0, 7),
        message: entry.commit.message.trim(),
        author: entry.commit.author.name,
        timestamp: entry.commit.committer.timestamp * 1000,
      }));
    } catch {
      return [];
    }
  }

  /** Текущий HEAD; null — репозиторий ещё не создан или пуст. */
  async head(): Promise<string | null> {
    try {
      const { git, fs } = await this.ensureRepo();
      return await git.resolveRef({ fs, dir: REPO_DIR, ref: 'HEAD' });
    } catch {
      return null;
    }
  }

  /** Ветки песочницы: текущая и все локальные. До первого коммита — только main. */
  async branches(): Promise<GitBranchInfo> {
    try {
      const { git, fs } = await this.ensureRepo();
      const currentRaw = await git.currentBranch({ fs, dir: REPO_DIR, fullname: false });
      const current = typeof currentRaw === 'string' && currentRaw ? currentRaw : 'main';
      const listed = await git.listBranches({ fs, dir: REPO_DIR });
      const branches = new Set<string>(listed);
      branches.add(current);
      return { current, branches: [...branches].sort((left, right) => left.localeCompare(right)) };
    } catch {
      return { current: 'main', branches: ['main'] };
    }
  }

  async createBranch(rawName: string, checkout = true): Promise<GitCommitResult> {
    const ref = cleanBranchName(rawName);
    if (!ref) {
      return {
        ok: false,
        message: 'Некорректное имя ветки: буквы, цифры, точка, дефис, подчёркивание и слэш.',
      };
    }

    try {
      const { git, fs } = await this.ensureRepo();
      if (!(await this.head())) {
        return { ok: false, message: 'Сначала сделайте git-чекпоинт: новой ветке нужен коммит.' };
      }

      const info = await this.branches();
      if (info.branches.includes(ref)) {
        return { ok: false, message: `Ветка ${ref} уже существует.` };
      }

      await git.branch({ fs, dir: REPO_DIR, ref, checkout });
      return {
        ok: true,
        message: `Ветка ${ref} создана${checkout ? ' и выбрана' : ''}.`,
      };
    } catch (error: unknown) {
      return { ok: false, message: `Ветка не создана: ${toMessage(error)}` };
    }
  }

  async checkoutBranch(rawName: string): Promise<GitCommitResult> {
    const ref = cleanBranchName(rawName);
    if (!ref) return { ok: false, message: 'Некорректное имя ветки.' };

    try {
      const { git, fs } = await this.ensureRepo();
      const info = await this.branches();
      if (!info.branches.includes(ref)) {
        return { ok: false, message: `Ветка ${ref} не найдена.` };
      }
      if (info.current === ref) {
        return { ok: true, message: `Уже открыта ветка ${ref}.` };
      }

      // Грязное дерево при переключении можно потерять: просим сначала чекпоинт.
      const changes = await this.status();
      if (changes.length > 0) {
        return {
          ok: false,
          message: 'Сначала закоммитьте изменения (git-чекпоинт), затем переключайте ветку.',
        };
      }

      await git.checkout({ fs, dir: REPO_DIR, ref });
      return { ok: true, message: `Переключено на ветку ${ref}.` };
    } catch (error: unknown) {
      return { ok: false, message: `Ветка не переключена: ${toMessage(error)}` };
    }
  }

  /**
   * Чекпоинт перед правками: грязный каталог коммитим, чистый оставляем как есть.
   * Возвращает oid, к которому можно откатиться, даже если новый коммит не создан.
   */
  async ensureCheckpoint(message: string): Promise<GitCommitResult> {
    const changes = await this.status();

    if (changes.length > 0) {
      const commit = await this.commit(message);
      return { ...commit, created: commit.ok };
    }

    const oid = await this.head();
    return {
      ok: true,
      created: false,
      ...(oid ? { oid } : {}),
      files: [],
      message: oid
        ? `Состояние уже зафиксировано (${oid.slice(0, 7)}), откат доступен`
        : 'Изменений нет: откатываться пока некуда',
    };
  }

  private async collectTree(
    git: GitApi,
    fs: GitFs,
    treeOid: string,
    prefix = '',
  ): Promise<Map<string, string>> {
    const files = new Map<string, string>();
    const { tree } = await git.readTree({ fs, dir: REPO_DIR, oid: treeOid });

    for (const entry of tree as TreeEntry[]) {
      const path = prefix ? `${prefix}/${entry.path}` : entry.path;

      if (entry.type === 'tree') {
        const nested = await this.collectTree(git, fs, entry.oid, path);
        for (const [nestedPath, content] of nested) files.set(nestedPath, content);
        continue;
      }

      if (entry.type !== 'blob' || !isTrackable(path)) continue;

      const { blob } = await git.readBlob({ fs, dir: REPO_DIR, oid: entry.oid });
      files.set(path, new TextDecoder().decode(blob));
    }

    return files;
  }

  /**
   * Откат к чекпоинту: файлы коммита возвращаются в рабочее дерево, а всё,
   * что появилось после него, удаляется. HEAD не двигаем — история остаётся,
   * а откат виден как обычная правка, которую можно закоммитить.
   */
  async restore(oid: string): Promise<GitCommitResult> {
    if (!/^[0-9a-f]{7,40}$/i.test(oid)) {
      return { ok: false, message: 'Некорректный идентификатор чекпоинта' };
    }

    try {
      const { git, fs } = await this.ensureRepo();
      const commit = await git.readCommit({ fs, dir: REPO_DIR, oid });
      const files = await this.collectTree(git, fs, commit.commit.tree);

      for (const path of this.vfs.listFiles()) {
        if (!isTrackable(path) || files.has(path)) continue;
        this.vfs.remove(path);
      }

      for (const [path, content] of files) {
        this.vfs.writeFile(path, content);
      }

      return {
        ok: true,
        oid,
        files: [...files.keys()],
        message: `Откат к ${oid.slice(0, 7)}: восстановлено ${filesLabel(files.size)}`,
      };
    } catch (error: unknown) {
      return { ok: false, message: `Откат не выполнен: ${toMessage(error)}` };
    }
  }
}
