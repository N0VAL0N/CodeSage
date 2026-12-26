/**
 * Prettier подключается динамически: редактор не тянет парсеры на старте, а
 * пользователь без форматирования работает как раньше. Поддерживаемые языки —
 * те, для которых есть готовые плагины; для остальных честно возвращаем
 * ошибку, а не портим файл.
 */

/**
 * Форматирование активного файла в браузере.
 *
 * Prettier подключается динамически: редактор не тянет парсеры на старте, а
 * пользователь без форматирования работает как раньше. Поддерживаемые языки —
 * те, для которых есть готовые плагины; для остальных честно возвращаем
 * ошибку, а не портим файл.
 */

export interface FormatResult {
  ok: boolean;
  code: string;
  error?: string;
}

export type PrettierParser =
  | 'typescript'
  | 'babel'
  | 'json'
  | 'css'
  | 'scss'
  | 'less'
  | 'html';

export function prettierParserForPath(path: string): PrettierParser | null {
  const extension = path.split('.').pop()?.toLowerCase() ?? '';

  switch (extension) {
    case 'ts':
    case 'tsx':
    case 'mts':
    case 'cts':
      return 'typescript';
    case 'js':
    case 'jsx':
    case 'mjs':
    case 'cjs':
      return 'babel';
    case 'json':
      return 'json';
    case 'css':
      return 'css';
    case 'scss':
    case 'sass':
      return 'scss';
    case 'less':
      return 'less';
    case 'html':
    case 'htm':
      return 'html';
    default:
      return null;
  }
}

export async function formatSource(
  path: string,
  source: string,
  options: { tabWidth?: number } = {},
): Promise<FormatResult> {
  const parser = prettierParserForPath(path);
  if (!parser) {
    return { ok: false, code: source, error: 'Для этого формата форматирование пока недоступно.' };
  }

  try {
    const [prettier, estree, babel, typescript, postcss, html] = await Promise.all([
      import('prettier/standalone'),
      import('prettier/plugins/estree'),
      import('prettier/plugins/babel'),
      import('prettier/plugins/typescript'),
      import('prettier/plugins/postcss'),
      import('prettier/plugins/html'),
    ]);

    const code = await prettier.format(source, {
      parser,
      plugins: [estree, babel, typescript, postcss, html],
      tabWidth: Math.min(8, Math.max(2, Math.round(options.tabWidth ?? 2))),
      useTabs: false,
      singleQuote: true,
      semi: true,
      printWidth: 100,
    });

    return { ok: true, code };
  } catch (cause) {
    return {
      ok: false,
      code: source,
      error: cause instanceof Error ? cause.message : String(cause),
    };
  }
}
