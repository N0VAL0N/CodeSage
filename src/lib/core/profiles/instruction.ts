import type { AgentMessage } from '../agent/history';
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
  'Файл уже есть — верни патч и укажи файл строкой прямо перед блоком:',
  'src/App.tsx',
  '```tsx',
  '<<<<<<< SEARCH',
  'точный старый код из файла',
  '=======',
  'новый код',
  '>>>>>>> REPLACE',
  '```',
].join('\n');

export function buildSystemInstruction(profile: ProfilePolicy): string {
  const allowed = new Set<string>(profile.tools);

  const rules: string[] = [
    'Не знаешь точного содержимого файла — сначала read_file. Нужно несколько файлов — запроси их все ОДНИМ ответом (несколько tool_calls сразу), не растягивай на раунды.',
  ];

  if (allowed.has('create_file')) {
    rules.push('Файла ещё нет — используй create_file (всё, кроме конфигов, кладём в src/).');
  }

  rules.push(PATCH_TEMPLATE);
  rules.push('В одном ответе можно вернуть несколько патчей — для разных файлов и для одного файла, но SEARCH должен совпадать с файлом байт-в-байт, включая отступы.');

  if (allowed.has('start_preview')) {
    rules.push('После правок вызывай start_preview и убедись, что сборка проходит.');
  }

  if (allowed.has('browser_snapshot')) {
    rules.push('Нужно понять, что реально видно на странице, — вызови browser_snapshot ОДИН раз: снимок сжатый, повторные вызовы ничего не добавят.');
  }

  if (allowed.has('git_commit')) {
    rules.push('Закончил шаг — git_commit с осмысленным сообщением. Что уже закоммичено, подскажет git_status (дешевле, чем перечитывать файлы).');
  } else if (allowed.has('git_status')) {
    rules.push('Что уже закоммичено, подскажет git_status (дешевле, чем перечитывать файлы).');
  }

  rules.push('Не выдумывай файлы, которых нет в скелете проекта. Прочитанное не повторяй: актуальна только последняя версия файла.');
  rules.push(...profile.rules);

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
 * Пара system-сообщений на каждый запрос: префикс (скелет проекта) остаётся
 * байт-в-байт, инструкция контура идёт второй и тоже стабильна внутри контура.
 */
export function buildSystemMessages(cachePrefix: string, profile: ProfilePolicy): AgentMessage[] {
  return [
    { role: 'system', content: cachePrefix },
    { role: 'system', content: buildSystemInstruction(profile) },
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
): AgentMessage[] {
  const instruction: AgentMessage = { role: 'system', content: buildSystemInstruction(profile) };
  const firstSystem = messages.findIndex((message) => message.role === 'system');
  const dialogue = messages.filter((message) => message.role !== 'system');

  if (firstSystem === -1) return [instruction, ...dialogue];

  return [messages[firstSystem], instruction, ...dialogue];
}
