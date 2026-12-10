import { Volume } from 'memfs';

/**
 * memfs резолвит относительные пути от cwd реального процесса, поэтому внутри
 * виртуальной ФС всегда работаем с абсолютными путями от корня '/'.
 */
function toAbsolute(path: string): string {
  const clean = path.replace(/\\/g, '/').replace(/^\.?\//, '');
  return clean ? `/${clean}` : '/';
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
}
