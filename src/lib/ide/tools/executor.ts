import type { CodeSageEngine } from '../engine';
import { checkAssignmentFileAccess } from '@/lib/classes/assignment-logic';
import { isDeviceMode } from '../browser/protocol';
import { executeSearchTool } from './search';

/** Границы файлов в режиме задания: приходят из политики преподавателя. */
export interface ToolScope {
  allowCreateFiles: boolean;
  allowedPaths: readonly string[];
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** Возвращает текст отказа или null, если путь можно трогать. */
function guardPath(path: string, scope: ToolScope | undefined, mode: 'read' | 'write' | 'create'): string | null {
  if (!scope) return null;

  const verdict = checkAssignmentFileAccess(path, scope, mode);
  return verdict.ok ? null : `Ошибка: ${verdict.error}`;
}

export async function executeIdeTool(
  toolName: string,
  args: Record<string, unknown>,
  engine: CodeSageEngine,
  scope?: ToolScope
): Promise<string> {
  try {
    switch (toolName) {
      case "read_file": {
        const path = asText(args.path);
        if (!path) return 'Ошибка: не указан path.';
        const denied = guardPath(path, scope, 'read');
        if (denied) return denied;
        return (await engine.readFile(path)) ?? `Файл ${path} не найден.`;
      }

      case "create_file": {
        const path = asText(args.path);
        if (!path) return 'Ошибка: не указан path.';

        // В режиме задания новый файл — отдельное разрешение преподавателя.
        const denied = guardPath(path, scope, 'create');
        if (denied) return denied;

        // Модель любит «создавать» файл, который уже есть в проекте: это молчаливая
        // перезапись чужого кода. Существующий файл меняется только патчем.
        const existing = await engine.readFile(path);
        if (existing !== null) {
          return `Ошибка: файл ${path} уже есть в песочнице — не перезаписывай его целиком. Верни SEARCH/REPLACE-патч с точным фрагментом из файла.`;
        }

        const res = await engine.writeFile(path, asText(args.content));
        return res.exitCode === 0 ? `Успех: файл ${path} создан.` : `Ошибка: ${res.output}`;
      }

      case "run_terminal_command": {
        const command = asText(args.command);
        if (!command) return 'Ошибка: не указана команда.';
        const res = await engine.runCommand(command);
        return res.exitCode === 0 ? `Успех: ${res.output}` : `Ошибка: ${res.output}`;
      }

      case "start_preview": {
        const html = await engine.getPreviewHtml();
        if (!html) return "Ошибка: не удалось собрать проект. Проверь код.";
        return "Успех: проект собран и готов к предпросмотру.";
      }

      case "browser_snapshot": {
        const device = isDeviceMode(args.device) ? args.device : undefined;
        const snapshot = await engine.domSnapshot(device);
        if (!snapshot) {
          return "Ошибка: предпросмотр не открыт — сначала start_preview и открой панель предпросмотра.";
        }
        return snapshot;
      }

      case "git_init": {
        const res = await engine.gitInit();
        return res.exitCode === 0 ? `Успех: ${res.output}` : `Ошибка: ${res.output}`;
      }

      case "git_commit": {
        const message = asText(args.message);
        if (!message) return 'Ошибка: не указано сообщение коммита.';
        const res = await engine.gitCommit(message);
        return res.exitCode === 0 ? `Успех: ${res.output}` : `Ошибка: ${res.output}`;
      }

      case "git_status": {
        const res = await engine.gitStatus();
        return res.output;
      }

      case "git_log": {
        const res = await engine.gitLog();
        return res.output;
      }

      case "search_code": {
        const query = asText(args.query);
        if (!query) return 'Ошибка: не указан query.';
        return executeSearchTool({ query }, engine);
      }

      case "find_symbol": {
        const query = asText(args.query);
        if (!query) return 'Ошибка: не указан query.';
        return engine.findSymbol(query);
      }

      default:
        return `Инструмент ${toolName} не найден.`;
    }
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return `Ошибка выполнения: ${message}`;
  }
}
