import { DEFAULT_BUDGET_LIMITS, compactTokens, type BudgetPlan } from "@/lib/core/agent/budget";

/**
 * Тарифная сетка CodeSage — единственный источник цен, названий и объёмов
 * квоты для интерфейса и маркетинга.
 *
 * Недельный лимит — то, что реально считает `token-budget.ts`; месячный потолок
 * — производная («4 недели по недельной норме»), он нужен только для
 * позиционирования и не проверяется отдельным счётчиком.
 */
export interface PlanCatalogEntry {
  id: BudgetPlan;
  name: string;
  priceRub: number;
  /** Период оплаты для карточки тарифа. */
  unit: string;
  /** Короткое позиционирование из бизнес-плана. */
  positioning: string;
  weeklyTokens: number;
  monthlyCeiling: number;
  features: string[];
  cta: string;
  href: string;
  popular?: boolean;
}

/** Сколько недель закладываем в месячный потолок для отображения. */
const MONTHLY_WEEKS = 4;

/** Докупка токенов сверх недельной квоты: цена и объём пакета. */
export const TOKEN_TOP_UP = {
  tokens: 2_000_000,
  priceRub: 299,
} as const;

function weeklyFeature(tokens: number, perSeat = false): string {
  const monthly = compactTokens(tokens * MONTHLY_WEEKS);
  return `${compactTokens(tokens)} токенов в неделю${perSeat ? " на команду из 5 человек" : ""} (до ${monthly} в месяц)`;
}

export const PLAN_CATALOG: readonly PlanCatalogEntry[] = [
  {
    id: "free",
    name: "Free",
    priceRub: 0,
    unit: "навсегда",
    positioning: "Попробовать: 1–2 сессии",
    weeklyTokens: DEFAULT_BUDGET_LIMITS.free,
    monthlyCeiling: DEFAULT_BUDGET_LIMITS.free * MONTHLY_WEEKS,
    features: [
      weeklyFeature(DEFAULT_BUDGET_LIMITS.free),
      "1 проект, один дефект за раз",
      "3 сессии с наставником в месяц",
      "Сократический уровень строгости",
      "Аудит кода без LLM",
    ],
    cta: "Начать бесплатно",
    href: "/register",
  },
  {
    id: "standard",
    name: "Standard",
    priceRub: 690,
    unit: "в месяц",
    positioning: "Небольшой проект, редизайн лендинга",
    weeklyTokens: DEFAULT_BUDGET_LIMITS.standard,
    monthlyCeiling: DEFAULT_BUDGET_LIMITS.standard * MONTHLY_WEEKS,
    features: [
      weeklyFeature(DEFAULT_BUDGET_LIMITS.standard),
      "5 проектов, все три уровня строгости",
      "150 сессий в месяц",
      "Сертификат по закрытым задачам",
      "Аудит-трейл за 30 дней",
    ],
    cta: "Подключить Standard",
    href: "/home",
  },
  {
    id: "pro",
    name: "Pro",
    priceRub: 1990,
    unit: "в месяц",
    positioning: "Активная разработка: 7 дней по ~1M новых токенов и запас",
    weeklyTokens: DEFAULT_BUDGET_LIMITS.pro,
    monthlyCeiling: DEFAULT_BUDGET_LIMITS.pro * MONTHLY_WEEKS,
    features: [
      weeklyFeature(DEFAULT_BUDGET_LIMITS.pro),
      "Личная генерация задач",
      "Все проекты и уровни строгости",
      "Приоритетная поддержка в чате",
      "Докупка токенов при исчерпании квоты",
    ],
    cta: "Подключить Pro",
    href: "/home",
    popular: true,
  },
  {
    id: "team",
    name: "Team",
    priceRub: 6990,
    unit: "в месяц · 5 человек",
    positioning: "Команда, несколько проектов",
    weeklyTokens: DEFAULT_BUDGET_LIMITS.team,
    monthlyCeiling: DEFAULT_BUDGET_LIMITS.team * MONTHLY_WEEKS,
    features: [
      weeklyFeature(DEFAULT_BUDGET_LIMITS.team, true),
      "Личная генерация задач",
      "Политика проекта (.md) и подпись переопределений",
      "Аудит-трейл и выгрузка за 12 месяцев",
      "Счёт и договор, NDA",
    ],
    cta: "Подключить Team",
    href: "/home",
  },
];

export function planEntry(plan: BudgetPlan): PlanCatalogEntry {
  return PLAN_CATALOG.find((entry) => entry.id === plan) ?? PLAN_CATALOG[0];
}

/** «690 ₽» / «0 ₽» — цена для карточек и текстов. */
export function formatPlanPrice(priceRub: number): string {
  return `${priceRub} ₽`;
}

// ==========================================
// Организации: ВУЗ, компания, преподаватель
// ==========================================

/**
 * Тарифы для организаций.
 *
 * Это НЕ `users.plan` (личный тариф остаётся `free` | `standard` | `pro` | `team` |
 * `tester`): организация покупает лицензию — `org_licenses.kind` плюс места.
 * Цена указана за место в месяц и убывает с объёмом пакета, поэтому итог считает
 * `institutionQuote(kind, seats)`, а не таблица «цена = константа».
 *
 * Цифры витринные (их легко заменить): структура «вид → базовая цена места →
 * минимальный пакет → скидка за объём» важнее конкретных рублей.
 */
export type InstitutionKind = "teacher" | "university" | "company";

export interface InstitutionTariff {
  id: InstitutionKind;
  name: string;
  /** Цена за место в месяц на минимальном пакете, до скидки за объём. */
  baseSeatPriceRub: number;
  /** Минимальное количество мест в пакете. */
  minSeats: number;
  positioning: string;
  features: string[];
}

export const INSTITUTION_KINDS: readonly InstitutionKind[] = ["teacher", "university", "company"];

export const INSTITUTION_CATALOG: readonly InstitutionTariff[] = [
  {
    id: "teacher",
    name: "Преподаватель",
    baseSeatPriceRub: 990,
    minSeats: 1,
    positioning: "Один преподаватель и его группы",
    features: [
      "Создание классов и заданий",
      "Скрытые тесты и отчёты по студентам",
      "Генератор заданий без недельной квоты",
    ],
  },
  {
    id: "university",
    name: "ВУЗ",
    baseSeatPriceRub: 490,
    minSeats: 30,
    positioning: "Кафедра или поток: места для студентов",
    features: [
      "Места для студентов: ключи активации",
      "Классы, задания, скрытые тесты и отчёты",
      "Единый счёт и договор, срок действия — год",
    ],
  },
  {
    id: "company",
    name: "Компания",
    baseSeatPriceRub: 790,
    minSeats: 5,
    positioning: "Онбординг и обучение разработчиков",
    features: [
      "Места для инженеров: ключи активации",
      "Классы и задания для внутренних курсов",
      "Отчёты по сдачам и история попыток",
    ],
  },
];

/** Скидка за объём: с какого числа мест и какая доля от базовой цены. */
const SEAT_DISCOUNTS: ReadonlyArray<{ from: number; share: number }> = [
  { from: 200, share: 0.4 },
  { from: 100, share: 0.3 },
  { from: 50, share: 0.2 },
  { from: 20, share: 0.1 },
];

export interface InstitutionQuote {
  kind: InstitutionKind;
  name: string;
  /** Мест в пакете (не меньше минимального). */
  seats: number;
  /** Цена за место в месяц после скидки за объём. */
  perSeatRub: number;
  /** Итог за месяц: места × цена места. */
  totalRub: number;
  /** Скидка за объём в долях: 0 — без скидки. */
  discount: number;
}

/** «teacher» / «university» / «company» — строго, мусор даёт `null`. */
export function institutionKind(value: unknown): InstitutionKind | null {
  return typeof value === "string" && (INSTITUTION_KINDS as readonly string[]).includes(value)
    ? (value as InstitutionKind)
    : null;
}

export function institutionTariff(kind: InstitutionKind): InstitutionTariff {
  return INSTITUTION_CATALOG.find((entry) => entry.id === kind) ?? INSTITUTION_CATALOG[0];
}

/**
 * Смета организации: сколько стоят места выбранного вида.
 *
 * Чистая функция без БД и `Date.now()` — её же показывает `PlanPanel` и по ней
 * считается счёт. Мест меньше минимального пакета не бывает: округляем вверх до
 * `minSeats`, иначе «ВУЗ на одного студента» стоил бы дешевле «Преподавателя».
 */
export function institutionQuote(kind: InstitutionKind, seats: number): InstitutionQuote {
  const tariff = institutionTariff(kind);
  const requested = Number.isFinite(seats) ? Math.floor(seats) : tariff.minSeats;
  const count = Math.max(tariff.minSeats, requested);
  const discount = SEAT_DISCOUNTS.find((tier) => count >= tier.from)?.share ?? 0;
  // Цену места держим круглой: «441 ₽» в счёте выглядит как ошибка расчёта.
  const perSeatRub = Math.round((tariff.baseSeatPriceRub * (1 - discount)) / 10) * 10;

  return {
    kind: tariff.id,
    name: tariff.name,
    seats: count,
    perSeatRub,
    totalRub: perSeatRub * count,
    discount,
  };
}
