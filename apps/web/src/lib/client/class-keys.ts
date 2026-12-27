/**
 * Личные ключи учеников класса: запросы к `/api/classes/[id]/keys`.
 *
 * Ключ — это пара «Имя → Ключ»: имя преподаватель придумывает сам (по нему он
 * узнаёт ученика в списке), код генерирует сервер. Ученик вводит код в профиле
 * и попадает в класс — без кода приглашения и без ручной выдачи ролей.
 */

export interface ClassKeyItem {
  id: string;
  name: string | null;
  code: string;
  used: boolean;
  usedBy: { name: string | null; email: string } | null;
  usedAt: string | null;
  createdAt: string;
}

export interface ClassKeyLicense {
  kindName: string;
  plan: string;
  seats: number;
  issuedKeys: number;
  seatsLeft: number;
  validUntil: string;
  active: boolean;
}

export interface ClassKeysLoad {
  state: 'ready' | 'guest' | 'error';
  keys: ClassKeyItem[];
  license: ClassKeyLicense | null;
  error: string | null;
}

export async function fetchClassKeys(classId: string): Promise<ClassKeysLoad> {
  try {
    const response = await fetch(`/api/classes/${classId}/keys`, { cache: 'no-store' });
    if (response.status === 401) return { state: 'guest', keys: [], license: null, error: null };

    const data = (await response.json()) as {
      keys?: ClassKeyItem[];
      license?: ClassKeyLicense | null;
      error?: string;
    };

    if (!response.ok) {
      return {
        state: 'error',
        keys: [],
        license: null,
        error: data.error ?? 'Не удалось загрузить ключи.',
      };
    }

    return { state: 'ready', keys: data.keys ?? [], license: data.license ?? null, error: null };
  } catch {
    return {
      state: 'error',
      keys: [],
      license: null,
      error: 'Сеть недоступна: проверьте соединение.',
    };
  }
}

export interface CreateKeyResult {
  ok: boolean;
  key?: ClassKeyItem;
  license?: ClassKeyLicense;
  error?: string;
}

export async function createClassKey(classId: string, name: string): Promise<CreateKeyResult> {
  try {
    const response = await fetch(`/api/classes/${classId}/keys`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    });

    const data = (await response.json()) as {
      key?: ClassKeyItem;
      license?: ClassKeyLicense;
      error?: string;
    };

    if (!response.ok || !data.key) {
      return { ok: false, error: data.error ?? 'Не получилось создать ключ: попробуйте ещё раз.' };
    }

    return { ok: true, key: data.key, license: data.license };
  } catch {
    return { ok: false, error: 'Сеть недоступна: проверьте соединение.' };
  }
}
