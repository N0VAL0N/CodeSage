import type { CodeSageEngine } from '../engine';
import { checkAssignmentFileAccess } from '@/lib/classes/assignment-logic';
import {
  isPlaceholderContent,
  validateToolCallBeforeExecution,
} from '@/lib/core/agent/tool-args';
import {
  createGithubRepo,
  enableGithubPages,
  fetchGithubRuns,
  pushProjectToGithub,
  setGithubSecret,
  type GithubRun,
} from '@/lib/client/github';
import { filesLabel } from '@/lib/client/plural';
import { rememberProjectGithubLink } from '@/lib/client/github-links';
import { isPushablePath } from '@/lib/github/repo';
import { isDeviceMode } from '../browser/protocol';
import { FILE_PAGE_CHARS, filePageNote, isWholeFile, lineRangeNote, takeFilePage, takeLineRange } from '../file-page';
import { formatFileOutline, missingSymbolMessage, readSymbolFragment } from '../file-outline';
import { executeGraphTool } from './graph';
import { executeSearchTool } from './search';
import { looksLikePatch } from './file-guards';

export { looksLikePatch };

/** Число из аргумента инструмента: модель шлёт и число, и строку «6000». */
function numberOf(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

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

/** Сборки, артефакты и Pages одним текстом: модель пересказывает его со ссылками. */
function formatGithubRuns(repo: string, runs: readonly GithubRun[], pagesUrl: string | null): string {
  const lines: string[] = [`Сборки ${repo}:`];

  if (runs.length === 0) {
    lines.push("запусков ещё нет: workflow появится после push с файлами .github/workflows/*.yml");
  }

  for (const run of runs.slice(0, 3)) {
    const state = run.conclusion ?? run.status;
    lines.push(`- ${run.name}: ${state}${run.branch ? ` (ветка ${run.branch})` : ""} — ${run.htmlUrl}`);

    for (const artifact of run.artifacts) {
      const size = artifact.sizeBytes ? `, ${Math.round(artifact.sizeBytes / 1024)} КБ` : "";
      lines.push(
        artifact.expired
          ? `  артефакт ${artifact.name}${size}: истёк — пересобери проект`
          : `  артефакт ${artifact.name}${size}: ${artifact.downloadUrl}`,
      );
    }
  }

  lines.push(pagesUrl ? `GitHub Pages: ${pagesUrl}` : "GitHub Pages не включён (github_enable_pages).");

  return lines.join("\n");
}

export async function executeIdeTool(
  toolName: string,
  args: Record<string, unknown>,
  engine: CodeSageEngine,
  scope?: ToolScope,
  /** Проект, к которому привязывается репозиторий после `github_*` от агента. */
  sessionId?: string
): Promise<string> {
  try {
    // Валидация аргументов до исполнения: пустой path и отсутствие content
    // возвращаются модели явным текстом, а не превращаются в молчаливый сбой.
    const invalidCall = validateToolCallBeforeExecution(toolName, args);
    if (invalidCall) return invalidCall;

    switch (toolName) {
      case "read_file": {
        const path = asText(args.path).trim();
        const denied = guardPath(path, scope, 'read');
        if (denied) return denied;

        const content = await engine.readFile(path);
        if (content === null) return `Файл ${path} не найден.`;

        // Оглавление: объявления и строки, без тела — один дешёвый вызов вместо
        // чтения файла целиком.
        if (args.outline === true) return formatFileOutline(path, content);

        // Фрагмент по имени символа: ровно объявление функции/класса.
        const symbolName = asText(args.symbol).trim();
        if (symbolName.length > 0) {
          const fragment = readSymbolFragment(path, content, symbolName);
          if (!fragment) return missingSymbolMessage(path, symbolName);
          return `${fragment.range.text}${lineRangeNote(path, fragment.range)}`;
        }

        // Срез по номерам строк — так модель думает о файле, когда видит «строки
        // 12–30» в search_code или оглавлении.
        if (numberOf(args.start) !== undefined || numberOf(args.end) !== undefined) {
          const range = takeLineRange(content, numberOf(args.start), numberOf(args.end));
          return `${range.text}${lineRangeNote(path, range)}`;
        }

        const offset = numberOf(args.offset);
        const limit = numberOf(args.limit);
        const page = takeFilePage(content, offset ?? 0, limit ?? FILE_PAGE_CHARS);

        // Весь файл без явного offset — ровно его содержимое, без подписи:
        // по нему `hasFreshFileRead` сверяет историю с текущим файлом.
        if (offset === undefined && isWholeFile(page)) return page.text;

        return `${page.text}${filePageNote(path, page)}`;
      }

      case "create_file": {
        const path = asText(args.path).trim();

        // В режиме задания новый файл — отдельное разрешение преподавателя.
        const denied = guardPath(path, scope, 'create');
        if (denied) return denied;

        const overwrite = args.overwrite === true;
        const existing = await engine.readFile(path);
        const content = asText(args.content);

        // Патч, отправленный как содержимое файла, — частая ошибка модели.
        // Отказываем до записи: иначе существующий файл будет испорчен, а
        // модель потратит лишние раунды на чтение и починку.
        if (looksLikePatch(content)) {
          return 'Ошибка: это патч, а не файл; используй patch-инструмент (SEARCH/REPLACE-блок), а не create_file.';
        }

        // Модель любит «создавать» файл, который уже есть в проекте: это молчаливая
        // перезапись чужого кода. Явный overwrite: true разрешает замену целиком,
        // но в режиме задания существующий файл всё равно должен входить в задание.
        if (existing !== null) {
          if (!overwrite) {
            return `Ошибка: файл ${path} уже есть в песочнице — не перезаписывай его целиком. Верни SEARCH/REPLACE-патч (1–10 строк) или create_file с overwrite: true, если файл нужно заменить целиком.`;
          }

          const writeDenied = guardPath(path, scope, 'write');
          if (writeDenied) return writeDenied;
        }

        // Заглушка — не результат работы. Проверяем после защиты существующего
        // файла, чтобы «уже есть» не подменялось сообщением про placeholder.
        if (isPlaceholderContent(content)) {
          return 'Ошибка: create_file получил заглушку вместо кода (placeholder или короче 10 символов). Напиши полный рабочий код файла и повтори вызов.';
        }

        const res = await engine.writeFile(path, content);
        if (res.exitCode !== 0) return `Ошибка: ${res.output}`;

        return existing !== null
          ? `Успех: файл ${path} перезаписан (overwrite: true).`
          : `Успех: файл ${path} создан.`;
      }

      case "append_file": {
        const path = asText(args.path).trim();
        const content = asText(args.content);

        // Дописываем только в существующий файл: иначе модель должна сначала
        // создать его через create_file с первой частью.
        const existing = await engine.readFile(path);
        if (existing === null) {
          return `Ошибка: файл ${path} не найден — сначала создай его через create_file с первой частью, затем дописывай остальные части через append_file.`;
        }

        const denied = guardPath(path, scope, 'write');
        if (denied) return denied;

        if (looksLikePatch(content)) {
          return 'Ошибка: это патч, а не часть файла; используй patch-инструмент (SEARCH/REPLACE-блок), а не append_file.';
        }

        const res = await engine.writeFile(path, `${existing}${content}`);
        if (res.exitCode !== 0) return `Ошибка: ${res.output}`;

        return `Успех: в файл ${path} дописано ${content.length} символов.`;
      }

      case "delete_file": {
        const path = asText(args.path).trim();

        // Режим задания: удаление файлов задания запрещено — студент может
        // потерять стартовый код, а преподаватель этого не разрешал.
        if (scope) return 'Ошибка: удаление файлов недоступно в режиме задания.';

        const clean = path.replace(/^\/+/, '');
        if (clean.startsWith('.git/')) return 'Ошибка: служебные файлы .git удалять нельзя.';

        const existing = await engine.readFile(path);
        if (existing === null) return `Ошибка: файл ${path} не найден.`;

        const res = await engine.deleteFile(path);
        if (res.exitCode !== 0) return `Ошибка: ${res.output}`;

        return `Успех: файл ${clean} удалён (вернуть можно откатом чекпоинта).`;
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
        return executeSearchTool({ query, context: args.context }, engine);
      }

      case "find_symbol": {
        const query = asText(args.query);
        if (!query) return 'Ошибка: не указан query.';
        return engine.findSymbol(query);
      }

      case "get_dependency_graph":
      case "get_call_graph":
      case "get_impact_analysis":
        return executeGraphTool(toolName, args, engine);

      case "github_create_repo": {
        const name = asText(args.name).trim();
        if (!name) return "Ошибка: не указано имя репозитория (name).";

        const res = await createGithubRepo({
          name,
          private: args.private !== false,
          description: asText(args.description),
        });
        if (!res.ok || !res.fullName) return `Ошибка: ${res.error ?? "репозиторий не создан."}`;

        const branch = res.defaultBranch ?? "main";
        // Привязка проекта сразу: вкладка «Изменения» показывает репозиторий в
        // реальном времени, а не после перезагрузки страницы.
        if (sessionId) rememberProjectGithubLink(sessionId, { repo: res.fullName, branch });

        return (
          `Успех: репозиторий ${res.fullName} создан (${res.private ? "приватный" : "публичный"}, ветка ${branch}, ` +
          "начальный коммит с README от auto_init). " +
          `Адрес: ${res.url}. Дальше — github_push с repo: ${res.fullName}: он отправит весь проект одним коммитом. ` +
          "Проверять, что уже лежит в репозитории, не нужно, и перечитывать файлы проекта тоже: источник истины — песочница."
        );
      }

      case "github_push": {
        const repo = asText(args.repo).trim();
        if (!repo) return "Ошибка: не указан репозиторий (repo: owner/repo).";

        // Снимок тот же, что у панели: только форматы воркспейса, без секретов и сборок.
        const paths = engine.getAllFiles().filter(isPushablePath);
        if (paths.length === 0) return "Ошибка: в проекте нет файлов для отправки.";

        const payload = await Promise.all(
          paths.map(async (path) => ({ path, content: (await engine.readFile(path)) ?? "" })),
        );

        const res = await pushProjectToGithub({
          repo,
          branch: asText(args.branch).trim() || "main",
          message: asText(args.message),
          files: payload,
        });
        if (!res.ok) return `Ошибка: ${res.error ?? "push не удался."}`;

        const pushedBranch = res.branch ?? "main";
        if (sessionId) rememberProjectGithubLink(sessionId, { repo, branch: pushedBranch });

        return (
          `Успех: отправлено ${filesLabel(res.files ?? payload.length)} в ${repo}@${pushedBranch}` +
          `${res.created ? " (ветка создана)" : ""}. Коммит: ${res.commitUrl ?? ""}. ` +
          "Репозиторий синхронизирован с песочницей: файлы в GitHub перечитывать и сверять не нужно."
        );
      }

      case "github_enable_pages": {
        const repo = asText(args.repo).trim();
        if (!repo) return "Ошибка: не указан репозиторий (repo: owner/repo).";

        const res = await enableGithubPages({ repo, branch: asText(args.branch).trim() || undefined });
        if (!res.ok || !res.url) return `Ошибка: ${res.error ?? "GitHub Pages не включён."}`;

        if (sessionId) {
          rememberProjectGithubLink(sessionId, { repo, branch: asText(args.branch).trim() || "main" });
        }

        return (
          `Успех: GitHub Pages ${res.created ? "включён" : "уже был включён"}` +
          `${res.buildType === "workflow" ? " (режим GitHub Actions)" : ` (ветка ${res.branch ?? ""})`}. ` +
          `Адрес: ${res.url}. После push запустится сборка — её статус покажет github_check_build.`
        );
      }

      case "github_set_secret": {
        const repo = asText(args.repo).trim();
        const name = asText(args.name).trim();
        const value = asText(args.value);
        if (!repo) return "Ошибка: не указан репозиторий (repo: owner/repo).";
        if (!name) return "Ошибка: не указано имя секрета (name, например BOT_TOKEN).";
        if (!value) return "Ошибка: не указано значение секрета (value). Если его нет, попроси пользователя вставить секрет в панели «GitHub».";

        const res = await setGithubSecret({ repo, name, value });
        if (!res.ok) return `Ошибка: ${res.error ?? "секрет не записан."}`;

        // Значение в ответ инструменту не возвращаем: иначе оно окажется в истории чата.
        return `Успех: секрет ${res.name ?? name} записан в ${repo}. Значение не сохраняется в чате.`;
      }

      case "github_check_build": {
        const repo = asText(args.repo).trim();
        if (!repo) return "Ошибка: не указан репозиторий (repo: owner/repo).";

        const res = await fetchGithubRuns({ repo, branch: asText(args.branch).trim() || undefined });
        if (!res.ok || !res.runs) return `Ошибка: ${res.error ?? "сборки недоступны."}`;

        return formatGithubRuns(repo, res.runs, res.pagesUrl ?? null);
      }

      default:
        return `Инструмент ${toolName} не найден.`;
    }
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return `Ошибка выполнения: ${message}`;
  }
}
