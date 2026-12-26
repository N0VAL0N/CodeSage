/**
 * Общий кэш списка классов.
 *
 * На `/classes` панель классов и панель заданий независимо запрашивают
 * `/api/classes`. Сервер на каждый такой запрос заново читает сессию и делает
 * выборку групп — дублирование видно и в сети, и в логах БД. Один общий
 * in-flight-промис превращает это в один запрос на страницу.
 */

export interface ClassSummary {
  id: string;
  name: string;
  description: string | null;
  inviteCode: string;
  role: 'teacher' | 'student';
  members: number;
  joinedAt: string;
}

export interface ClassesResult {
  state: 'ready' | 'guest' | 'error';
  classes: ClassSummary[];
  error: string | null;
}

const TTL_MS = 30_000;

let cached: ClassesResult | null = null;
let cachedAt = 0;
let inFlight: Promise<ClassesResult> | null = null;

function remember(result: ClassesResult): ClassesResult {
  cached = result;
  cachedAt = Date.now();
  inFlight = null;
  return result;
}

export function invalidateClasses(): void {
  cached = null;
  cachedAt = 0;
  inFlight = null;
}

export async function fetchClasses(options: { force?: boolean } = {}): Promise<ClassesResult> {
  if (!options.force && cached && Date.now() - cachedAt < TTL_MS) {
    return cached;
  }

  if (!inFlight) {
    inFlight = fetch('/api/classes', { cache: 'no-store' })
      .then(async (response): Promise<ClassesResult> => {
        if (response.status === 401) return { state: 'guest', classes: [], error: null };

        const data = (await response.json()) as { classes?: ClassSummary[]; error?: string };
        if (!response.ok) {
          return {
            state: 'error',
            classes: [],
            error: data.error ?? 'Не удалось загрузить классы.',
          };
        }

        return { state: 'ready', classes: data.classes ?? [], error: null };
      })
      .catch(() => ({
        state: 'error' as const,
        classes: [],
        error: 'Сеть недоступна: проверьте соединение.',
      }))
      .then(remember);
  }

  return inFlight;
}
