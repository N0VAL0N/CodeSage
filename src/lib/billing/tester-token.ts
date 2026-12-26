/**
 * Токен тарифа «Тестировщик».
 *
 * Список токенов живёт в серверной переменной `CODESAGE_TESTER_TOKENS`
 * (через запятую) и в репозиторий не попадает. Токен не одноразовый: его
 * вводят в профиле, чтобы включить тариф `tester` аккаунту, и один токен
 * может открыть тариф нескольким тестировщикам. Сравнение без регистра и
 * пробелов — как у `isUnlimitedIdentity`; пустой список ничего не открывает.
 *
 * Файл чистый: роут активации проверяет токен до обращения к БД, а UI видит
 * только имя переменной.
 */
export const TESTER_TOKENS_ENV = 'CODESAGE_TESTER_TOKENS';

export function isTesterToken(code: string, allowlist: string | null | undefined): boolean {
  const candidate = code.trim().toLowerCase();
  if (!candidate) return false;

  return (allowlist ?? '')
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean)
    .includes(candidate);
}
