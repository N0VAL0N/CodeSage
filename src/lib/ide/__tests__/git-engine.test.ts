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
      { path: 'src/App.tsx', state: 'modified' },
      { path: 'src/utils.ts', state: 'added' },
    ]);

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

  it('не тащит в коммит служебные каталоги', async () => {
    const { vfs, git } = createRepo();
    vfs.writeFile('node_modules/left-pad/index.js', 'module.exports = 1;');
    vfs.writeFile('dist/bundle.js', 'console.log(1);');

    const commit = await git.commit('только исходники');

    expect(commit.files).toEqual(['package.json', 'src/App.tsx']);
  });
});
