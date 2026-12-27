import type { MaskResult, PlanStep, StepStatus } from '../lib/core/types';
import type { BudgetState } from '../lib/core/agent/budget';
import type { AgentPlanView } from '../lib/core/agent/global-plan';
import type { PlanProgress, PlanUnitView } from '../lib/core/plan/repository';

/** Виды прогресса/юнита живут в ядре плана: тип один на сервер и клиент. */
export type { PlanUnitView };
export type PlanProgressView = PlanProgress;

// ==========================================
// 0. Конверт сессии
// ==========================================
/**
 * Данные, которые клиент возвращает на сервер вместе с sessionId.
 * Нужны, чтобы восстановить сессию, если запрос попал в другой
 * serverless-инстанс (Vercel). cachePrefix собирается из них детерминированно,
 * поэтому кэш промпта не инвалидируется.
 */
export interface ProjectEnvelope {
  skeletonText: string;
  policyMd?: string;
}

// ==========================================
// 1. Анализ проекта (/api/project/analyze)
// ==========================================
export interface AnalyzeProjectRequest {
  files: Array<{ path: string; content: string }>;
  policyMd?: string;
  /**
   * Обновить существующую сессию, а не создавать новую. Нужно для
   * принудительного обновления скелета из актуальной песочницы перед стартом
   * агента: cachePrefix меняется один раз, а серверный план видит свежие файлы.
   */
  sessionId?: string;
}

export interface AnalyzeProjectResponse {
  success: boolean;
  blocked: boolean;
  blockReason?: string;
  /** Файл, который заблокировал проект (для диагностики). */
  blockedFile?: string;
  /** Человекочитаемая ошибка, когда анализ не дал результата. */
  error?: string;
  skeletonText?: string;
  masks?: MaskResult[];
  estimatedTokens?: number;
  sessionId?: string; // Уникальный ID сессии для дальнейшей работы
  /** Сколько файлов попало в скелет. */
  parsedFiles?: number;
  /** Сколько файлов отфильтровано политикой (тесты, сборки, .d.ts). */
  skipped?: number;
  /** Файлы, которые не удалось разобрать (ошибка парсера). */
  failed?: Array<{ path: string; reason: string }>;
}

// ==========================================
// 2. Чат с наставником (/api/mentor/chat)
// ==========================================
export interface MentorChatRequest {
  sessionId: string;
  message: string;
  stepId?: string; // ID текущего шага (если есть): попытка начисляется на него
  project?: ProjectEnvelope; // восстановление сессии на другом инстансе
  /**
   * Работа внутри задания класса: сервер проверяет членство в классе и не
   * списывает недельную квоту — в режиме задания её заменяют политика файлов
   * и анти-оффтоп.
   */
  assignmentId?: string;
  /** Текущий файл из песочницы: уходит в динамическую часть промпта наставника. */
  code?: string;
  fileName?: string;
  /** Сообщение об ошибке компиляции/тестов, если студент её прислал. */
  error?: string;
}

// Формат SSE-событий, которые будет отдавать сервер:
// event: attempt -> data: { "attempts": 2, "hintLevel": 2, "hint": "Локализация", ... }
// event: message -> data: { "text": "Привет, как дела?" }
// event: usage   -> data: { "promptTokens": 100, "cacheHitTokens": 50, ... }
// event: done    -> data: {}

// ==========================================
// 3. Управление планом (/api/plan/next)
// ==========================================
export interface PlanNextRequest {
  sessionId: string;
  project?: ProjectEnvelope; // восстановление сессии на другом инстансе
  doneSeqs?: number[]; // какие шаги клиент уже закрыл (если сессия пересоздана)
  userTask?: string; // первая задача: по ней модель адаптирует маршрут
  /** Юнит маршрута: клиент передаёт следующий незакрытый. */
  unitId?: string;
  trackId?: string;
}

export interface PlanNextResponse {
  nextStep: PlanStep | null;
  progress: PlanProgressView;
  unit: PlanUnitView | null;
  track: { id: string; title: string };
  /** Маршрут из репозитория или шаги, адаптированные моделью. */
  source: "curriculum" | "llm";
  attempts: number;
  hintLevel: number;
  /** Человекочитаемое имя уровня подсказки («локализация») либо null. */
  hint: string | null;
}

export interface PlanStepRequest {
  sessionId: string;
  stepId: string;
  status: StepStatus;
  result?: string | null;
  tokensUsed?: number;
  project?: ProjectEnvelope;
}

export interface PlanStepResponse {
  step: PlanStep | null;
  steps: PlanStep[];
  /** XP за закрытие; 0, если шаг уже был закрыт (идемпотентность). */
  awardedXp: number;
  progress: PlanProgressView;
  unit: PlanUnitView | null;
}

// ==========================================
// 4. Общий план агента (/api/agent/plan)
// ==========================================
/**
 * План задачи генерируется один раз и живёт в KV. `ensure` возвращает
 * существующий план и только при его отсутствии идёт в модель — повторный
 * запуск агента не платит за тот же маршрут.
 */
export interface AgentPlanRequest {
  action: 'ensure' | 'advance' | 'reset';
  sessionId: string;
  /** Первая задача сессии: нужна только для `ensure` без плана. */
  task?: string;
  /** Конверт сессии: восстановление на другом serverless-инстансе. */
  project?: ProjectEnvelope;
  /** Режим задания: границы файлов проверяет сервер. */
  assignmentId?: string;
  /** `advance`: какой шаг закрыт. */
  stepId?: string;
  result?: string | null;
}

export interface AgentPlanResponse {
  plan: AgentPlanView | null;
  /** true — план создан этим запросом, false — вернулся из KV. */
  created?: boolean;
  /** Остаток квоты после генерации плана (если план не был найден). */
  budget?: BudgetState;
  usage?: {
    promptTokens: number;
    completionTokens: number;
    cacheHitTokens: number;
    cacheMissTokens: number;
  };
}
