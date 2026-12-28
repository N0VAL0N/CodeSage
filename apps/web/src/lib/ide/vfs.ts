import { Volume } from 'memfs';
import { normalizeVfsPath } from './vfs-path';

/**
 * memfs резолвит относительные пути от cwd реального процесса, поэтому внутри
 * виртуальной ФС всегда работаем с абсолютными путями от корня '/'. Саму
 * нормализацию делят VFS и мини-терминал (`vfs-path.ts`).
 */
function toAbsolute(path: string): string {
  return normalizeVfsPath(path);
}

export class VirtualFileSystem {
  public vol: Volume;

  constructor() {
    this.vol = new Volume();
  }

  /**
   * Промис-API memfs для isomorphic-git: он ждёт обычный fs.promises
   * (readFile/writeFile/mkdir/stat/readdir/...), а не синхронные вызовы.
   */
  get fsPromises() {
    return this.vol.promises;
  }

  writeFile(path: string, content: string) {
    const target = toAbsolute(path);
    // memfs не создаёт родительские каталоги сам — иначе запись в src/... падает
    const dir = target.split('/').slice(0, -1).join('/');
    if (dir) this.vol.mkdirSync(dir, { recursive: true });
    this.vol.writeFileSync(target, content);
  }

  readFile(path: string): string | null {
    const target = toAbsolute(path);
    try {
      if (this.vol.existsSync(target)) {
        return this.vol.readFileSync(target, 'utf8') as string;
      }
    } catch {
      // ignore
    }
    return null;
  }

  exists(path: string): boolean {
    return this.vol.existsSync(toAbsolute(path));
  }

  /** Именно файл, а не каталог: нужно резолверу импортов ('./components' → index.tsx). */
  isFile(path: string): boolean {
    try {
      return this.vol.statSync(toAbsolute(path)).isFile();
    } catch {
      return false;
    }
  }

  ls(path: string): string[] {
    const target = toAbsolute(path);
    try {
      if (!this.vol.existsSync(target)) return [];
      return this.vol.readdirSync(target) as string[];
    } catch {
      return [];
    }
  }

  /**
   * Удаление доступно откату чекпоинта, редактору и инструменту агента
   * `delete_file`; файл возвращается откатом чекпоинта перед агентом.
   */
  remove(path: string): boolean {
    try {
      this.vol.unlinkSync(toAbsolute(path));
      return true;
    } catch {
      return false;
    }
  }

  /** Переименование файла: содержимое копируется в новый путь, старый удаляется. */
  rename(from: string, to: string): boolean {
    const source = this.readFile(from);
    if (source === null || !this.isFile(from) || this.exists(to)) return false;
    this.writeFile(to, source);
    return this.remove(from);
  }

  /** Все файлы VFS относительными путями — для полного восстановления из коммита. */
  listFiles(): string[] {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const item of this.ls(dir)) {
        const fullPath = dir === '/' ? `/${item}` : `${dir}/${item}`;
        if (this.isFile(fullPath)) {
          files.push(fullPath.replace(/^\//, ''));
        } else {
          walk(fullPath);
        }
      }
    };
    walk('/');
    return files;
  }
}
