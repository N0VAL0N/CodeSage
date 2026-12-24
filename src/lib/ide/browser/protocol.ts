/**
 * Контракт моста «воркспейс ↔ песочница предпросмотра».
 *
 * Зачем мост: DOM-агенту нельзя показывать модели каждый шаг — это дорого.
 * Модель один раз строит план, harness исполняет его в родительском окне, а в
 * iframe уезжает только известный набор действий из `BRIDGE_ACTIONS`. Никакого
 * `eval` и никаких переходов на чужие адреса: документ в песочнице один.
 *
 * Все лимиты собраны здесь же, потому что они — часть экономики токенов:
 * снимок уходит модели обрезанным до `SNAPSHOT_MAX_CHARS`, шаг журнала — до
 * `STEP_MAX_CHARS`, план — не длиннее `MAX_PLAN_STEPS`.
 */

/** Каналы сообщений: запрос и ответ помечены по-разному, чтобы их нельзя было спутать. */
export const BRIDGE_REQUEST = 'codesage-dom-req' as const;
export const BRIDGE_RESPONSE = 'codesage-dom-res' as const;

export type BridgeAction = 'snapshot' | 'click' | 'type' | 'wait' | 'assert' | 'read' | 'open';

/** Действия, которые сценарий может попросить у документа. */
export const BRIDGE_ACTIONS: readonly BridgeAction[] = [
  'snapshot',
  'click',
  'type',
  'wait',
  'assert',
  'read',
  'open',
];

export interface BridgeArgs {
  /** Номер узла из последнего снимка — переживает один шаг, дальше ссылка устаревает. */
  ref?: number;
  selector?: string;
  text?: string;
  /** Только внутренние переходы: `#id` в том же документе. */
  target?: string;
  timeoutMs?: number;
}

export interface BridgeRequest {
  __codesage: typeof BRIDGE_REQUEST;
  id: string;
  action: BridgeAction;
  args?: BridgeArgs;
}

export interface BridgeReply {
  ok: boolean;
  result?: unknown;
  error?: string;
}

/** Узел в том виде, в каком его отдаёт скрипт внутри iframe (плоский список, порядок документа). */
export interface RawDomNode {
  depth: number;
  /** 0 — сам `body`: у него нет ссылки, кликать по нему нечего. */
  ref: number;
  tag: string;
  text: string;
  interactive?: boolean;
  attrs?: Record<string, string>;
}

export type DeviceMode = 'desktop' | 'mobile';

export interface DeviceProfile {
  id: DeviceMode;
  label: string;
  /** Ширина iframe: media queries предпросмотра реагируют именно на неё. */
  width: number | null;
  height: number | null;
}

export const DEVICE_PROFILES: Record<DeviceMode, DeviceProfile> = {
  desktop: { id: 'desktop', label: 'Desktop', width: null, height: null },
  mobile: { id: 'mobile', label: 'Mobile · 390×844', width: 390, height: 844 },
};

export function isDeviceMode(value: unknown): value is DeviceMode {
  return value === 'desktop' || value === 'mobile';
}

export interface SnapshotPayload {
  nodes: RawDomNode[];
  total: number;
  truncated: boolean;
  lang?: string;
  /** Фактический viewport iframe: агент видит, в каком режиме снят DOM. */
  viewport?: { width: number; height: number };
}

export const SNAPSHOT_MAX_NODES = 400;
/** Сколько символов снимка разрешено отправить модели (≈350 токенов). */
export const SNAPSHOT_MAX_CHARS = 1_400;
/** Одна строка журнала шага: больше модели не нужно, она не пересказывает DOM. */
export const STEP_MAX_CHARS = 160;
export const MAX_PLAN_STEPS = 8;
export const STEP_TIMEOUT_MS = 4_000;
export const SNAPSHOT_TIMEOUT_MS = 3_000;
/** Сколько ждём, пока предпросмотр соберётся и iframe установит мост. */
export const PREVIEW_READY_TIMEOUT_MS = 8_000;
export const PREVIEW_READY_POLL_MS = 150;
