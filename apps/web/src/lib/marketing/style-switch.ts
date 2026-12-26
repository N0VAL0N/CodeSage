/**
 * Переключатель стиля лендинга: основной («строгий») и альтернативный (`/landing`).
 *
 * Пока это временный «мостик» между двумя вариантами. Когда проект разделится на
 * контуры (вузы, компании, массовый пользователь), маршруты и стили разъедутся,
 * а эта функция станет ненужной.
 */

export type LandingStyle = "classic" | "alt";

const CLASSIC_TO_ALT: Record<string, string> = {
  "/": "/landing",
  "/how-it-works": "/landing/how-it-works",
  "/security": "/landing/security",
  "/pricing": "/landing/pricing",
  "/business": "/landing/business",
};

const ALT_TO_CLASSIC: Record<string, string> = {
  "/landing": "/",
  "/landing/how-it-works": "/how-it-works",
  "/landing/security": "/security",
  "/landing/pricing": "/pricing",
  "/landing/business": "/business",
  // В основном лендинге отдельной страницы для вузов пока нет — ведём на B2B.
  "/landing/universities": "/business",
};

/** Куда ведёт кнопка «Смена стиля» с текущего пути. */
export function styleSwitchHref(pathname: string, from: LandingStyle): string {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname || "/";

  if (from === "classic") return CLASSIC_TO_ALT[path] ?? "/landing";
  return ALT_TO_CLASSIC[path] ?? "/";
}
