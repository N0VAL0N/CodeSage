import { VISUAL_DESIGN_GUIDE } from '../agent/design-guide';
import type { AgentMessage } from '../agent/history';
import { MAX_FILE_CHUNK_CHARS } from '../agent/tool-args';
import { SEARCH_RECOMMENDED_LINES } from '../diff/applier';
import { FILE_PAGE_CHARS } from '../../ide/file-page';
import type { ProfilePolicy } from './types';

/**
 * Системная часть промпта — единственное место, где контур влияет на модель.
 *
 * Требование кэша: `buildSystemInstruction` — чистая функция от профиля.
 * Никаких дат, счётчиков и пользовательских данных: иначе префикс поедет и
 * DeepSeek перестанет попадать в кэш.
 */

const HEADER = 'Ты — инженер, который меняет код проекта в Web-IDE.';

const PATCH_TEMPLATE = [
  'Файл уже есть — верни минимальный патч и укажи файл строкой прямо перед блоком:',
  'src/App.tsx',
  '```tsx',
  '<<<<<<< SEARCH',
  `1–${SEARCH_RECOMMENDED_LINES} строк точного старого кода`,
  '=======',
  'новый код',
  '>>>>>>> REPLACE',
  '```',
].join('\n');

export interface SystemInstructionOptions {
  /** Автономный режим: дописать правила профиля для прохода по плану без остановок. */
  autonomous?: boolean;
}

export function buildSystemInstruction(
  profile: ProfilePolicy,
  options: SystemInstructionOptions = {},
): string {
  const allowed = new Set<string>(profile.tools);

  const rules: string[] = [
    'Скелет проекта и граф зависимостей — обязательный первый контекст. Не перечитывай уже прочитанные файлы и не изучай проект повторно.',
    'Не знаешь точного содержимого файла — сначала read_file. Нужно несколько файлов — запроси их все ОДНИМ ответом (несколько tool_calls сразу), не растягивай на раунды.',
    allowed.has('create_file')
      ? 'Не отвечай текстом о том, что собираешься сделать; сразу вызывай инструмент. План → действие в том же ответе: нужно создать файл — вызывай create_file, изменить — верни SEARCH/REPLACE-патч. Не пиши «сейчас создам/исправлю» без действия.'
      : 'Не отвечай текстом о том, что собираешься сделать; сразу вызывай инструмент. План → действие в том же ответе: не пиши «сейчас сделаю» без вызова инструмента или патча.',
  ];

  rules.push(
    `Не читай файл целиком, если нужен фрагмент: read_file с start/end (номера строк), symbol: "имя" (объявление функции или класса) или outline: true (оглавление файла). Большой файл читай частями: read_file с offset и limit (один ответ — до ${FILE_PAGE_CHARS} символов). Если в ответе написано «показано M из N» или «показаны строки M–N из K» — бери продолжение из подписи: offset или start: N+1. Не повторяй cat и не ищи sed/head/tail: их нет.`,
  );

  if (allowed.has('create_file')) {
    rules.push(
      'Файла ещё нет — используй create_file целиком одним вызовом. Существующий файл целиком — только create_file с overwrite: true. Фронтенд-код живёт в src/, а бот, сервер, воркфлоу и скрипты кладём туда, где их ждут: bot.js, server.js, requirements.txt, .github/workflows/*.yml в корне проекта.',
    );
  }

  if (allowed.has('create_file')) {
    rules.push(
      'Ты инженер проекта, а не генератор страниц. Задача не про интерфейс (бот, API, сервер, скрипт, библиотека, публикация) — не делай вёрстку и лендинг: пиши логику, конфиги и воркфлоу, которые просили.',
    );
  }

  if (allowed.has('create_file') && allowed.has('append_file')) {
    rules.push(
      `Новый файл создаётся целиком одним create_file — разбивать его на части не нужно, размер не ограничен. Лимит ${MAX_FILE_CHUNK_CHARS} символов действует только на append_file и на create_file с overwrite: true: больше — дописывай append_file по частям или правь SEARCH/REPLACE-патчами.`,
    );
  }

  rules.push(PATCH_TEMPLATE);
  rules.push(
    `В одном ответе можно вернуть несколько патчей — для разных файлов и для одного файла. SEARCH — минимальный: 1–${SEARCH_RECOMMENDED_LINES} строк. Жёсткого лимита строк нет: применяется точное совпадение или нестрогое по отступам (как у Cline), поэтому бери минимальный фрагмент, который однозначно находится в файле.`,
  );

  if (allowed.has('start_preview')) {
    rules.push(
      'Собери и проверь предпросмотр ОДИН раз в конце этапа, а не после каждого файла; повторно вызывай только если сборка упала и ты её починил.',
    );
  }

  if (allowed.has('browser_snapshot')) {
    rules.push('Нужно понять, что реально видно на странице, — вызови browser_snapshot ОДИН раз: снимок сжатый, повторные вызовы ничего не добавят.');
  }

  rules.push(
    'Независимые проверки (browser_snapshot и lint/test в терминале) вызывай одним ответом несколькими tool_calls сразу, а не двумя раундами. В одном батче изменяющие вызовы исполняются по порядку, читающие — параллельно.',
  );

  if (allowed.has('git_commit')) {
    rules.push(
      'Коммить 1–2 раза на задачу, в конце этапа, а не после каждого файла. Если коммитишь, вызывай git_status и git_commit двумя tool_calls в одном ответе (статус исполнится до коммита), а не двумя раундами. Что уже закоммичено, подскажет git_status (дешевле, чем перечитывать файлы).',
    );
  } else if (allowed.has('git_status')) {
    rules.push('Что уже закоммичено, подскажет git_status (дешевле, чем перечитывать файлы).');
  }

  if (allowed.has('github_push')) {
    rules.push(
      'Публикация в GitHub: новый репозиторий — github_create_repo (по умолчанию приватный), отправка кода — github_push (полный снимок песочницы одним коммитом), GitHub Pages — github_enable_pages (для мини-приложения Telegram — без branch), статус сборок и APK — github_check_build. Просят создать репозиторий или выложить проект — сразу вызывай github_create_repo с именем из названия проекта (латиница, цифры, дефис): не спрашивай имя, не объясняй, что собираешься сделать, и не уточняй, нужен ли репозиторий. GitHub может быть не подключён: тогда не выдумывай адреса, а попроси пользователя подключить его в панели «GitHub» на вкладке «Изменения». Ссылки на репозиторий, страницу и артефакт давай в ответе markdown-ссылками. Проверять, что лежит в репозитории, и перечитывать файлы проекта после публикации не нужно: песочница — источник истины.',
    );

    if (allowed.has('github_enable_pages')) {
      rules.push(
        'Выкладываешь бота, мини-приложение или сайт — порядок такой: github_create_repo → github_push → github_enable_pages → github_check_build, и репозиторий с Pages заводятся в начале работы, а не в конце: без включённых Pages адрес страницы отдаёт 404 до первой сборки. Адрес страницы бери только из ответа github_enable_pages, а если в ответе 404 — включи Pages сам этим же инструментом, а не проси пользователя.',
      );
    }
  }

  rules.push(
    'Не выдумывай файлы, которых нет в скелете проекта. Прочитанное не повторяй: актуальна только последняя версия файла.',
  );
  rules.push(
    'Если в корне проекта есть AGENTS.md, HARDCODE.md или .codesage/rules.md — это правила проекта. Их текст приходит отдельным блоком «ПРАВИЛА ПРОЕКТА»; если блока нет — прочитай такие файлы через read_file до первой правки и следуй им.',
  );
  if (allowed.has('delete_file')) {
    rules.push(
      'Не оставляй мёртвый код и дубли: неиспользуемый файл удаляй через delete_file — удаление обратимо, чекпоинт перед агентом вернёт файл; нужный компонент переиспользуй. Не переписывай старый неиспользуемый компонент на 200 строк ради красоты и не трать на него время.',
    );
  } else {
    rules.push(
      'Не оставляй мёртвый код и дубли: новый файл или компонент должен использоваться, одинаковые CSS-блоки не дублируй.',
    );
  }
  rules.push(...profile.rules);
  if (allowed.has('create_file')) {
    rules.push(VISUAL_DESIGN_GUIDE);
  }
  if (options.autonomous && profile.autonomousRules.length > 0) {
    rules.push(...profile.autonomousRules);
  }

  const lines = [
    HEADER,
    `Контур: ${profile.title} (${profile.id}) — ${profile.audience}.`,
    `Разрешённые инструменты: ${profile.tools.join(', ')}. Других нет: вызов инструмента вне списка отклоняется движком.`,
    '',
    'Правила:',
    ...rules.map((rule, index) => `${index + 1}. ${rule}`),
  ];

  return lines.join('\n');
}

/**
 * Промпт наставника для чата (`/api/mentor/chat`).
 *
 * Отдельно от `buildSystemInstruction`: там правила инструментов агента, здесь —
 * роль и формат ответа. Без этой части модель видела только скелет проекта и
 * блок «состояние попытки», принимала его за задание и отвечала про «фокус
 * задачи» вместо вопроса студента.
 *
 * Как и основной промпт — чистая функция от профиля: кэш-префикс не должен
 * «дёргаться» от запроса к запросу.
 */
export function buildMentorInstruction(profile: ProfilePolicy): string {
  const rules: string[] = [
    'Отвечай на вопрос из последнего сообщения пользователя. Шаг плана, скелет и состояние попытки — фон: не пересказывай их и не спорь с ними, разговор ведёт пользователь.',
    'Русский язык, обращение на «ты», 3–6 предложений. Без вступлений вида «здесь проблема с фокусом задачи» и без пересказа задания.',
    'Готовый код не пиши, пока это не разрешено уровнем подсказки: на первом уровне — класс проблемы и один наводящий вопрос.',
    'Не хватает данных (нет кода файла или текста ошибки) — попроси ровно то, чего не хватает, и остановись.',
    'Не выдумывай файлы, функции и переменные, которых нет в скелете проекта. Прочитанное не повторяй.',
    ...profile.rules,
  ];

  return [
    'Ты — наставник CodeSage: помогаешь разработчику разобраться в его собственном коде.',
    `Контур: ${profile.title} (${profile.id}) — ${profile.audience}.`,
    '',
    'Правила:',
    ...rules.map((rule, index) => `${index + 1}. ${rule}`),
  ].join('\n');
}

/**
 * Пара system-сообщений на каждый запрос: префикс (скелет проекта) остаётся
 * байт-в-байт, инструкция контура идёт второй и тоже стабильна внутри контура.
 */
export function buildSystemMessages(
  cachePrefix: string,
  profile: ProfilePolicy,
  options: SystemInstructionOptions = {},
): AgentMessage[] {
  return [
    { role: 'system', content: cachePrefix },
    { role: 'system', content: buildSystemInstruction(profile, options) },
  ];
}

/**
 * Серверная нормализация: первый system-месседж (кэш-префикс) не трогаем,
 * все остальные заменяем инструкцией профиля. Так клиент не может прислать
 * свой промпт, а старые сохранённые истории не тянут вчерашние правила.
 */
export function enforceSystemMessages(
  messages: readonly AgentMessage[],
  profile: ProfilePolicy,
  options: SystemInstructionOptions = {},
): AgentMessage[] {
  const instruction: AgentMessage = {
    role: 'system',
    content: buildSystemInstruction(profile, options),
  };
  const firstSystem = messages.findIndex((message) => message.role === 'system');
  const dialogue = messages.filter((message) => message.role !== 'system');

  if (firstSystem === -1) return [instruction, ...dialogue];

  return [messages[firstSystem], instruction, ...dialogue];
}
