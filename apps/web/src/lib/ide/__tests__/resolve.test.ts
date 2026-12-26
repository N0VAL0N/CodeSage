import { describe, it, expect } from 'vitest';
import { VirtualFileSystem } from '../vfs';
import { loaderFor, normalizeVfsPath, resolveVfsRequest } from '../resolve';

function createVfs() {
  const vfs = new VirtualFileSystem();
  vfs.writeFile('package.json', '{"name":"demo"}');
  vfs.writeFile('src/main.tsx', 'export {};');
  vfs.writeFile('src/App.tsx', 'export default function App() { return null; }');
  vfs.writeFile('src/utils.ts', 'export const noop = () => {};');
  vfs.writeFile('src/components/index.tsx', 'export const Row = () => null;');
  vfs.writeFile('src/lib/db.ts', 'export const db = {};');
  return vfs;
}

describe('normalizeVfsPath', () => {
  it('срезает ведущие слеши и схлопывает сегменты', () => {
    expect(normalizeVfsPath('/src/App.tsx')).toBe('src/App.tsx');
    expect(normalizeVfsPath('./src/./App.tsx')).toBe('src/App.tsx');
    expect(normalizeVfsPath('src//App.tsx')).toBe('src/App.tsx');
    expect(normalizeVfsPath('src\\App.tsx')).toBe('src/App.tsx');
  });
});

describe('resolveVfsRequest', () => {
  it('добавляет расширение: ./App → src/App.tsx', () => {
    const vfs = createVfs();
    expect(resolveVfsRequest(vfs, 'src/main.tsx', './App')).toBe('src/App.tsx');
    expect(resolveVfsRequest(vfs, 'src/main.tsx', './utils')).toBe('src/utils.ts');
  });

  it('добавляет расширение CSS: ./styles → src/styles.css', () => {
    const vfs = createVfs();
    vfs.writeFile('src/styles.css', 'body { margin: 0; }');
    expect(resolveVfsRequest(vfs, 'src/main.tsx', './styles')).toBe('src/styles.css');
  });

  it('находит JSON без явного расширения', () => {
    const vfs = createVfs();
    vfs.writeFile('src/config.json', '{"debug":true}');
    expect(resolveVfsRequest(vfs, 'src/main.tsx', './config')).toBe('src/config.json');
  });

  it('разворачивает импорт каталога в index-файл', () => {
    const vfs = createVfs();
    expect(resolveVfsRequest(vfs, 'src/App.tsx', './components')).toBe('src/components/index.tsx');
  });

  it('поднимается на уровень выше: ../lib/db', () => {
    const vfs = createVfs();
    expect(resolveVfsRequest(vfs, 'src/api/orders.ts', '../lib/db')).toBe('src/lib/db.ts');
  });

  it('находит корневой файл без точки', () => {
    const vfs = createVfs();
    expect(resolveVfsRequest(vfs, '', 'package.json')).toBe('package.json');
  });

  it('возвращает null для npm-пакета, которого нет в VFS', () => {
    const vfs = createVfs();
    expect(resolveVfsRequest(vfs, 'src/main.tsx', 'pg')).toBeNull();
    expect(resolveVfsRequest(vfs, 'src/main.tsx', './missing')).toBeNull();
  });
});

describe('loaderFor', () => {
  it('подбирает loader по расширению', () => {
    expect(loaderFor('src/App.tsx')).toBe('tsx');
    expect(loaderFor('src/db.ts')).toBe('ts');
    expect(loaderFor('src/plain.js')).toBe('js');
    expect(loaderFor('src/plain.mjs')).toBe('js');
    expect(loaderFor('src/plain.cjs')).toBe('js');
    expect(loaderFor('src/module.mts')).toBe('ts');
    expect(loaderFor('src/module.cts')).toBe('ts');
    expect(loaderFor('src/legacy.jsx')).toBe('jsx');
    expect(loaderFor('src/styles.css')).toBe('css');
    expect(loaderFor('package.json')).toBe('json');
  });
});
