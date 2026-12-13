/**
 * Оценка стоимости агентского прогона «React-калькулятор» без вызова модели.
 *
 * Зачем: дневная квота считается в «новых» токенах (`billableTokens`), а деньги
 * зависят от кэша и времени суток. Скрипт собирает реальный кэш-префикс из
 * шаблона `react-ts`, добавляет схемы инструментов контура `dev_solo` и
 * прогоняет записанный сценарий из пяти раундов. Внешних запросов нет — цифры
 * можно получить на CI и без `DEEPSEEK_API_KEY`.
 *
 * Два режима кэша:
 *   cold — каждый раунд платит весь вход (худший случай: DeepSeek ещё не успел
 *          записать кэш, а раунды идут подряд);
 *   warm — префикс предыдущего раунда попадает в кэш (лучший случай, он же
 *          случается со второго сообщения в сессии).
 *
 * Запуск: `npm run cost:agent`.
 */

import { calculateRoundCost, MARKUP, RUB_PER_YUAN } from '../src/lib/billing/pricing';
import { buildSystemInstruction } from '../src/lib/core/profiles/instruction';
import { filterTools, getProfile } from '../src/lib/core/profiles/registry';
import { processProject } from '../src/lib/core/pipeline';
import { buildTemplateProject } from '../src/lib/client/project-templates';
import { billableTokens, DEFAULT_BUDGET_LIMITS } from '../src/lib/core/agent/budget';
import { estimateCostUsd, formatTokens, type Usage } from '../src/lib/client/usage';
import { ideTools } from '../src/lib/ide/tools';

/**
 * Оценка токенов по символам. Для латиницы и кода 1 токен ≈ 4 символа, но
 * русский текст в токенизаторе DeepSeek заметно «дороже» — считаем кириллицу
 * как 2 символа на токен. Иначе схемы инструментов и правила контура
 * занижаются почти вдвое.
 */
function estimateTokens(text: string): number {
  const cyrillic = text.match(/[\u0400-\u04FF]/g)?.length ?? 0;
  const rest = Math.max(text.length - cyrillic, 0);
  return Math.ceil(cyrillic / 2 + rest / 4);
}

/** Итоговый код калькулятора: по нему меряем ответы модели во 2–4 раундах. */
const CALCULATOR_FILES: Record<string, string> = {
  'src/lib/calc.ts': `export type Operator = "+" | "-" | "*" | "/";

export interface CalcState {
  display: string;
  accumulator: number | null;
  operator: Operator | null;
  waitingForOperand: boolean;
}

export const initialCalcState: CalcState = {
  display: "0",
  accumulator: null,
  operator: null,
  waitingForOperand: false,
};

function apply(left: number, right: number, operator: Operator): number {
  switch (operator) {
    case "+":
      return left + right;
    case "-":
      return left - right;
    case "*":
      return left * right;
    case "/":
      return right === 0 ? Number.NaN : left / right;
  }
}

export function formatResult(value: number): string {
  if (!Number.isFinite(value)) return "Ошибка";
  return String(Number(value.toPrecision(12)));
}

export function inputDigit(state: CalcState, digit: string): CalcState {
  if (state.waitingForOperand || state.display === "0") {
    return { ...state, display: digit, waitingForOperand: false };
  }
  const next = state.display + digit;
  return { ...state, display: next.length > 15 ? state.display : next };
}

export function inputDot(state: CalcState): CalcState {
  if (state.waitingForOperand) return { ...state, display: "0.", waitingForOperand: false };
  return state.display.includes(".") ? state : { ...state, display: state.display + "." };
}

export function clearAll(): CalcState {
  return initialCalcState;
}

export function toggleSign(state: CalcState): CalcState {
  if (state.display === "0") return state;
  const next = state.display.startsWith("-") ? state.display.slice(1) : "-" + state.display;
  return { ...state, display: next };
}

export function percent(state: CalcState): CalcState {
  const value = Number(state.display) / 100;
  return { ...state, display: formatResult(value) };
}

export function chooseOperator(state: CalcState, operator: Operator): CalcState {
  const current = Number(state.display);

  if (state.accumulator !== null && state.operator && !state.waitingForOperand) {
    const result = apply(state.accumulator, current, state.operator);
    return {
      display: formatResult(result),
      accumulator: result,
      operator,
      waitingForOperand: true,
    };
  }

  return { ...state, accumulator: current, operator, waitingForOperand: true };
}

export function equals(state: CalcState): CalcState {
  if (state.accumulator === null || !state.operator) return state;
  const result = apply(state.accumulator, Number(state.display), state.operator);
  return { display: formatResult(result), accumulator: null, operator: null, waitingForOperand: true };
}
`,
  'src/components/CalculatorButton.tsx': `import React from "react";

interface CalculatorButtonProps {
  label: string;
  onClick: () => void;
  variant?: "digit" | "operator" | "action";
  wide?: boolean;
}

const COLORS = {
  digit: { background: "#1f2937", color: "#f9fafb" },
  operator: { background: "#2563eb", color: "#ffffff" },
  action: { background: "#4b5563", color: "#ffffff" },
} as const;

export function CalculatorButton({
  label,
  onClick,
  variant = "digit",
  wide = false,
}: CalculatorButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        gridColumn: wide ? "span 2" : undefined,
        padding: "16px 0",
        borderRadius: 12,
        border: "none",
        fontSize: 18,
        cursor: "pointer",
        ...COLORS[variant],
      }}
    >
      {label}
    </button>
  );
}
`,
  'src/components/Calculator.tsx': `import React, { useCallback, useState } from "react";
import {
  chooseOperator,
  clearAll,
  equals,
  initialCalcState,
  inputDigit,
  inputDot,
  percent,
  toggleSign,
  type CalcState,
  type Operator,
} from "../lib/calc";
import { CalculatorButton } from "./CalculatorButton";

const DIGITS = ["7", "8", "9", "4", "5", "6", "1", "2", "3"];

export function Calculator() {
  const [state, setState] = useState<CalcState>(initialCalcState);

  const digit = useCallback((value: string) => setState((current) => inputDigit(current, value)), []);
  const operator = useCallback(
    (value: Operator) => setState((current) => chooseOperator(current, value)),
    [],
  );

  return (
    <section style={{ maxWidth: 320, margin: "32px auto", fontFamily: "system-ui, sans-serif" }}>
      <output
        aria-live="polite"
        style={{
          display: "block",
          padding: "24px 16px",
          borderRadius: 16,
          background: "#111827",
          color: "#f9fafb",
          fontSize: 36,
          textAlign: "right",
        }}
      >
        {state.display}
      </output>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8, marginTop: 12 }}>
        <CalculatorButton label="AC" variant="action" onClick={() => setState(clearAll())} />
        <CalculatorButton label="±" variant="action" onClick={() => setState(toggleSign)} />
        <CalculatorButton label="%" variant="action" onClick={() => setState(percent)} />
        <CalculatorButton label="÷" variant="operator" onClick={() => operator("/")} />

        {DIGITS.map((value) => (
          <CalculatorButton key={value} label={value} onClick={() => digit(value)} />
        ))}

        <CalculatorButton label="0" wide onClick={() => digit("0")} />
        <CalculatorButton label="." onClick={() => setState(inputDot)} />
        <CalculatorButton label="=" variant="operator" onClick={() => setState(equals)} />
        <CalculatorButton label="×" variant="operator" onClick={() => operator("*")} />
        <CalculatorButton label="−" variant="operator" onClick={() => operator("-")} />
        <CalculatorButton label="+" variant="operator" onClick={() => operator("+")} />
      </div>
    </section>
  );
}
`,
};

const APP_PATCH = `import React from "react";
import { Calculator } from "./components/Calculator";

export const APP_NAME = "Калькулятор";

export default function App() {
  return (
    <main style={{ fontFamily: "system-ui, sans-serif", maxWidth: 720, margin: "0 auto", padding: 24 }}>
      <h1 style={{ margin: 0, fontSize: 24 }}>{APP_NAME}</h1>
      <Calculator />
    </main>
  );
}`;

const FIX_PATCH = `export function formatResult(value: number): string {
  if (!Number.isFinite(value)) return "Ошибка";
  const rounded = Math.round(value * 1e12) / 1e12;
  return String(rounded);
}`;

interface ScenarioRound {
  label: string;
  /** Токены ответа модели: текст, tool_calls и код в create_file/патчах. */
  completionTokens: number;
  /** Токены результатов инструментов, которые попадут в следующий запрос. */
  toolTokens: number;
}

interface RoundUsage extends Usage {
  label: string;
  billable: number;
}

function pct(value: number): string {
  return `${Math.round(value * 100)}%`;
}

function printRound(round: RoundUsage, index: number): void {
  const line = [
    `#${index + 1}`.padEnd(3),
    round.label.padEnd(26),
    `вход ${formatTokens(round.promptTokens).padStart(6)}`,
    `кэш ${formatTokens(round.cacheHitTokens).padStart(6)}`,
    `промах ${formatTokens(round.cacheMissTokens).padStart(6)}`,
    `выход ${formatTokens(round.completionTokens).padStart(5)}`,
    `квота ${formatTokens(round.billable).padStart(6)}`,
  ];
  console.log(line.join('  '));
}

function totalUsage(rounds: readonly RoundUsage[]): Usage {
  return rounds.reduce<Usage>(
    (total, round) => ({
      promptTokens: total.promptTokens + round.promptTokens,
      completionTokens: total.completionTokens + round.completionTokens,
      cacheHitTokens: total.cacheHitTokens + round.cacheHitTokens,
      cacheMissTokens: total.cacheMissTokens + round.cacheMissTokens,
    }),
    { promptTokens: 0, completionTokens: 0, cacheHitTokens: 0, cacheMissTokens: 0 },
  );
}

function runScenario(
  staticTokens: number,
  rounds: readonly ScenarioRound[],
  warmCache: boolean,
): RoundUsage[] {
  const request =
    'Сделай React-калькулятор: цифры, + − × ÷, сброс, смена знака и проценты. ' +
    'Сначала прочитай существующие файлы.';
  let conversationTokens = estimateTokens(request);
  let previousPrompt = 0;
  const result: RoundUsage[] = [];

  for (const round of rounds) {
    const promptTokens = staticTokens + conversationTokens;
    // Первый раунд кэша ещё нет; дальше warm-сценарий попадает в префикс
    // предыдущего запроса, а всё новое (ответ + tool-результаты) — промах.
    const cacheHitTokens = warmCache ? previousPrompt : 0;
    const cacheMissTokens = Math.max(promptTokens - cacheHitTokens, 0);
    const usage: Usage = {
      promptTokens,
      completionTokens: round.completionTokens,
      cacheHitTokens,
      cacheMissTokens,
    };

    result.push({
      ...usage,
      label: round.label,
      billable: billableTokens(usage),
    });

    previousPrompt = promptTokens;
    conversationTokens += round.completionTokens + round.toolTokens;
  }

  return result;
}

function printSummary(title: string, rounds: readonly RoundUsage[]): void {
  const totals = totalUsage(rounds);
  const billable = rounds.reduce((sum, round) => sum + round.billable, 0);
  const hitRate = totals.promptTokens > 0 ? totals.cacheHitTokens / totals.promptTokens : 0;

  // 14 декабря 2026 — понедельник: 02:00 UTC это peak, 12:00 UTC — off-peak.
  const offPeak = new Date('2026-12-14T12:00:00Z');
  const peak = new Date('2026-12-14T02:00:00Z');
  const rubOffPeak = calculateRoundCost(
    totals.cacheHitTokens,
    totals.cacheMissTokens,
    totals.completionTokens,
    offPeak,
  );
  const rubPeak = calculateRoundCost(
    totals.cacheHitTokens,
    totals.cacheMissTokens,
    totals.completionTokens,
    peak,
  );
  const usd = estimateCostUsd(totals);
  const quotaShare = billable / DEFAULT_BUDGET_LIMITS.free;

  console.log(`\n${title}`);
  rounds.forEach(printRound);
  console.log('-'.repeat(92));
  console.log(
    [
      'итог'.padEnd(3),
      ''.padEnd(26),
      `вход ${formatTokens(totals.promptTokens).padStart(6)}`,
      `кэш ${formatTokens(totals.cacheHitTokens).padStart(6)}`,
      `промах ${formatTokens(totals.cacheMissTokens).padStart(6)}`,
      `выход ${formatTokens(totals.completionTokens).padStart(5)}`,
      `квота ${formatTokens(billable).padStart(6)}`,
    ].join('  '),
  );
  console.log(
    `Кэш: ${pct(hitRate)} входа · квота ${formatTokens(billable)} из ` +
      `${formatTokens(DEFAULT_BUDGET_LIMITS.free)} (${pct(quotaShare)})`,
  );
  console.log(
    `Цена бизнеса: ${rubOffPeak.toFixed(3)} ₽ off-peak · ${rubPeak.toFixed(3)} ₽ peak ` +
      `(${RUB_PER_YUAN} ₽/¥, наценка ${MARKUP}×)`,
  );
  console.log(`Цена в интерфейсе (USD-прайс): ${usd.toFixed(5)} $`);
}

async function main(): Promise<void> {
  const template = buildTemplateProject('react-ts', 'Калькулятор');
  const analyzed = await processProject({ files: template.files, policyMd: template.policyMd });

  if (analyzed.blocked || !analyzed.payload) {
    throw new Error(`Шаблон заблокирован пайплайном: ${analyzed.blockReason ?? 'без причины'}`);
  }

  const profile = getProfile('dev_solo');
  const tools = filterTools(ideTools, profile);
  const instruction = buildSystemInstruction(profile);

  const prefixTokens = estimateTokens(analyzed.payload.cachePrefix);
  const instructionTokens = estimateTokens(instruction);
  const toolTokens = estimateTokens(JSON.stringify(tools));
  const staticTokens = prefixTokens + instructionTokens + toolTokens;

  console.log('=== Статическая часть запроса ===');
  console.log(
    `Скелет react-ts: ${analyzed.skeleton.totalFiles} файлов, ` +
      `${analyzed.skeleton.totalFunctions} функций`,
  );
  console.log(`Кэш-префикс (скелет + политика): ${prefixTokens} токенов`);
  console.log(`Инструкция контура dev_solo: ${instructionTokens} токенов`);
  console.log(`Схемы инструментов (${tools.length}): ${toolTokens} токенов`);
  console.log(`Итого на каждый раунд до диалога: ${staticTokens} токенов`);

  const calculatorSource = Object.values(CALCULATOR_FILES).join('\n');
  const readResults = [
    template.files.find((file) => file.path === 'src/App.tsx')?.content ?? '',
    template.files.find((file) => file.path === 'src/components/Counter.tsx')?.content ?? '',
  ].join('\n');

  // Сценарий: чтение → создание файлов → предпросмотр с ошибкой → починка →
  // финальный текст. Числа ответов выведены из реального объёма кода выше.
  const rounds: ScenarioRound[] = [
    {
      label: 'read App + Counter',
      completionTokens: 120,
      toolTokens: estimateTokens(readResults),
    },
    {
      label: 'create calculator',
      completionTokens: estimateTokens(calculatorSource + APP_PATCH) + 200,
      toolTokens: 30,
    },
    {
      label: 'start_preview',
      completionTokens: 80,
      toolTokens: estimateTokens('Сборка не прошла: src/lib/calc.ts:56 Unexpected token'),
    },
    {
      label: 'fix NaN formatting',
      completionTokens: estimateTokens(FIX_PATCH) + 100,
      toolTokens: estimateTokens('Файл src/lib/calc.ts обновлён. Предпросмотр перезапущен.'),
    },
    {
      label: 'final answer',
      completionTokens: 180,
      toolTokens: 0,
    },
  ];

  const cold = runScenario(staticTokens, rounds, false);
  const warm = runScenario(staticTokens, rounds, true);

  printSummary('Холодный кэш (худший случай, раунды подряд)', cold);
  printSummary('Тёплый кэш (префикс записан, лучший случай)', warm);

  console.log(
    '\nКвота считает промахи + ответ, попадания в кэш бесплатны для лимита. ' +
      'Разница cold/warm — это цена того, что DeepSeek не успел записать кэш между раундами.',
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});

