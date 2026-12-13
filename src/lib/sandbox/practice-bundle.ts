import { resolveModuleRequest } from '@/lib/classes/module-resolver';

/**
 * Сборка кода личной практики в CJS для браузерного `new Function`.
 *
 * Вынесено из `generated-run.ts`, чтобы тот же код исполнял wasm-воркер:
 * главный поток не должен инициализировать esbuild-wasm. Модуль чистый:
 * esbuild приходит аргументом, React-заглушки — локальные строки.
 */

export interface PracticeFile {
  path: string;
  content: string;
}

export type PracticeEsbuild = typeof import('esbuild-wasm/lib/browser.js');

const ENTRY = '__codesage_practice_entry__.ts';

function extensionOf(path: string): string {
  return path.split('.').pop()?.toLowerCase() ?? '';
}

function loaderFor(path: string): 'tsx' | 'ts' | 'jsx' | 'js' | 'json' | null {
  const ext = extensionOf(path);
  if (ext === 'tsx') return 'tsx';
  if (ext === 'ts' || ext === 'mts' || ext === 'cts') return 'ts';
  if (ext === 'jsx') return 'jsx';
  if (ext === 'js' || ext === 'mjs' || ext === 'cjs') return 'js';
  if (ext === 'json') return 'json';
  return null;
}

/** Заглушки React: тесты проверяют чистые функции, а не рендер. */
function stubSource(request: string): string {
  if (request === 'react') {
    return `
const React = {
  Fragment: 'Fragment',
  createElement: function (type, props) {
    var children = Array.prototype.slice.call(arguments, 2);
    return { type: type, props: Object.assign({}, props, { children: children }) };
  },
  useState: function (value) { return [value, function () {}]; },
  useEffect: function () {},
  useMemo: function (factory) { return factory(); },
  useRef: function (value) { return { current: value }; },
};
module.exports = React;
module.exports.default = React;
`;
  }

  if (request === 'react/jsx-runtime' || request === 'react/jsx-dev-runtime') {
    return `
function jsx(type, props, key) { return { type: type, props: props, key: key }; }
module.exports = { jsx: jsx, jsxs: jsx, jsxDEV: jsx, Fragment: 'Fragment' };
`;
  }

  return `
module.exports = {
  createRoot: function () { return { render: function () {}, unmount: function () {} }; },
  render: function () {},
  createPortal: function (node) { return node; },
};
`;
}

export async function bundlePracticeEntry(
  files: readonly PracticeFile[],
  entryFile: string,
  esbuild: PracticeEsbuild,
): Promise<string> {
  const byPath = new Map(files.map((file) => [file.path, file]));
  const entry = `import * as __module from ${JSON.stringify(`./${entryFile}`)};\nexport { __module };`;

  const result = await esbuild.build({
    stdin: {
      contents: entry,
      loader: 'ts',
      resolveDir: '',
      sourcefile: ENTRY,
    },
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'neutral',
    target: 'es2020',
    jsx: 'automatic',
    logLevel: 'silent',
    plugins: [
      {
        name: 'codesage-practice',
        setup(build) {
          build.onResolve({ filter: /.*/ }, (args) => {
            const request = args.path;

            if (
              /^react(\/jsx-(dev-)?runtime)?$/.test(request) ||
              /^react-dom(\/client)?$/.test(request)
            ) {
              return { path: request, namespace: 'stub' };
            }

            const resolved = resolveModuleRequest(args.importer, request, (candidate) =>
              byPath.has(candidate),
            );
            if (resolved) return { path: resolved, namespace: 'vfs' };

            return { errors: [{ text: `Не найден модуль: ${request}` }] };
          });

          build.onLoad({ filter: /.*/, namespace: 'vfs' }, (args) => {
            const source = byPath.get(args.path);
            if (!source) return { errors: [{ text: `Файл не найден: ${args.path}` }] };

            const ext = extensionOf(args.path);
            if (ext === 'css' || ext === 'md' || ext === 'html') {
              return { contents: 'module.exports = {};', loader: 'js' };
            }

            const loader = loaderFor(args.path);
            if (!loader) return { errors: [{ text: `Формат не исполняется: ${args.path}` }] };
            return { contents: source.content, loader };
          });

          build.onLoad({ filter: /.*/, namespace: 'stub' }, (args) => ({
            contents: stubSource(args.path),
            loader: 'js',
          }));
        },
      },
    ],
  });

  const output = result.outputFiles?.[0];
  if (!output) throw new Error('esbuild не вернул JavaScript для задачи');
  return output.text;
}
