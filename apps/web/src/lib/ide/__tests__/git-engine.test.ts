import { describe, it, expect } from 'vitest';
import { VirtualFileSystem } from '../vfs';
import { GitEngine } from '../git-engine';

function createRepo() {
  const vfs = new VirtualFileSystem();
  vfs.writeFile('src/App.tsx', 'export default function App() { return null; }');
  vfs.writeFile('package.json', '{"name":"demo"}');
  return { vfs, git: new GitEngine(vfs) };
}

describe('GitEngine', () => {
  it('инициализирует репозиторий с веткой main', async () => {
    const { git } = createRepo();
    const result = await git.init();

    expect(result.ok).toBe(true);
    expect(result.message).toContain('main');
  });

  it('показывает новые файлы и коммитит их настоящим oid', async () => {
    const { git } = createRepo();

    expect((await git.status()).map((change) => change.path).sort()).toEqual([
      'package.json',
      'src/App.tsx',
    ]);

    const commit = await git.commit('первый коммит');

    expect(commit.ok).toBe(true);
    expect(commit.oid).toMatch(/^[0-9a-f]{40}$/);
    expect(commit.files).toHaveLength(2);

    // После коммита рабочее дерево чистое: statusMatrix совпал с HEAD.
    expect(await git.status()).toEqual([]);
  });

  it('пишет историю в log и не даёт создать пустой коммит', async () => {
    const { git } = createRepo();

    await git.commit('первый');
    const empty = await git.commit('второй');

    expect(empty.ok).toBe(false);
    expect(empty.message).toContain('Нет изменений');

    const log = await git.log();
    expect(log).toHaveLength(1);
    expect(log[0].message).toBe('первый');
    expect(log[0].shortOid).toHaveLength(7);
    expect(log[0].author).toBe('CodeSage Agent');
  });

  it('видит правки после коммита', async () => {
    const { vfs, git } = createRepo();

    await git.commit('база');
    vfs.writeFile('src/App.tsx', 'export default function App() { return <h1>new</h1>; }');
    vfs.writeFile('src/utils.ts', 'export const one = 1;');

    const changes = await git.status();
    expect(changes).toEqual([
      expect.objectContaining({ path: 'src/App.tsx', state: 'modified' }),
      expect.objectContaining({ path: 'src/utils.ts', state: 'added' }),
    ]);
    expect(changes.every((change) => typeof change.modifiedAt === 'number')).toBe(true);

    const second = await git.commit('правки');
    expect(second.files).toEqual(['src/App.tsx', 'src/utils.ts']);
    expect(await git.log()).toHaveLength(2);
  });

  it('отказывается коммитить без сообщения', async () => {
    const { git } = createRepo();
    const result = await git.commit('   ');

    expect(result.ok).toBe(false);
    expect(result.message).toContain('без сообщения');
  });

  it('возвращает файл к чекпоинту и удаляет добавленные после него', async () => {
    const { vfs, git } = createRepo();

    const base = await git.commit('база');
    expect(base.ok).toBe(true);

    // Чекпоинт на чистом каталоге не создаёт лишний коммит и отдаёт HEAD.
    const clean = await git.ensureCheckpoint('перед правкой');
    expect(clean.ok).toBe(true);
    expect(clean.created).toBe(false);
    expect(clean.oid).toBe(base.oid);

    // Плохая правка: меняем файл и добавляем новый.
    vfs.writeFile('src/App.tsx', 'export default function App() { throw new Error("bad"); }');
    vfs.writeFile('src/Broken.ts', 'export const broken = true;');

    const restored = await git.restore(base.oid as string);
    expect(restored.ok).toBe(true);
    expect(vfs.readFile('src/App.tsx')).toContain('return null');
    expect(vfs.readFile('src/Broken.ts')).toBeNull();
  });

  it('возвращает удалённый файл при откате к чекпоинту', async () => {
    const { vfs, git } = createRepo();
    const base = await git.commit('база');
    expect(base.ok).toBe(true);

    expect(vfs.remove('src/App.tsx')).toBe(true);
    expect(vfs.readFile('src/App.tsx')).toBeNull();
    expect(await git.status()).toEqual([
      expect.objectContaining({ path: 'src/App.tsx', state: 'deleted' }),
    ]);

    const restored = await git.restore(base.oid as string);
    expect(restored.ok).toBe(true);
    expect(vfs.readFile('src/App.tsx')).toContain('return null');
  });

  it('ensureCheckpoint коммитит грязное состояние перед правками', async () => {
    const { vfs, git } = createRepo();

    const result = await git.ensureCheckpoint('перед агентом');
    expect(result.ok).toBe(true);
    expect(result.created).toBe(true);
    expect(result.files?.sort()).toEqual(['package.json', 'src/App.tsx']);

    vfs.writeFile('src/App.tsx', 'export default function App() { return <p>new</p>; }');
    const second = await git.ensureCheckpoint('перед патчем');
    expect(second.created).toBe(true);
    expect(second.oid).toMatch(/^[0-9a-f]{40}$/);
  });

  it('создаёт ветку от коммита и переключается только на чистом дереве', async () => {
    const { vfs, git } = createRepo();

    expect(await git.branches()).toEqual({ current: 'main', branches: ['main'] });
    expect((await git.createBranch('feature/ui')).ok).toBe(false);

    await git.commit('база');
    const created = await git.createBranch('feature/ui');
    expect(created.ok).toBe(true);
    expect(created.message).toContain('feature/ui');

    const afterCreate = await git.branches();
    expect(afterCreate.current).toBe('feature/ui');
    expect(afterCreate.branches).toEqual(['feature/ui', 'main']);

    // На грязном дереве переключение отклоняется, чтобы не потерять правки.
    vfs.writeFile('src/App.tsx', 'export default function App() { return "dirty"; }');
    const dirty = await git.checkoutBranch('main');
    expect(dirty.ok).toBe(false);
    expect(dirty.message).toContain('чекпоинт');

    await git.commit('правка в ветке');
    const switched = await git.checkoutBranch('main');
    expect(switched.ok).toBe(true);
    expect((await git.branches()).current).toBe('main');
  });

  it('не тащит в коммит служебные каталоги', async () => {
    const { vfs, git } = createRepo();
    vfs.writeFile('node_modules/left-pad/index.js', 'module.exports = 1;');
    vfs.writeFile('dist/bundle.js', 'console.log(1);');

    const commit = await git.commit('только исходники');

    expect(commit.files).toEqual(['package.json', 'src/App.tsx']);
  });
});
