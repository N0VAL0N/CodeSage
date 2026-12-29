import { NextResponse } from 'next/server';
import OpenAI from 'openai';
import { ideTools } from '@/lib/ide/tools';
import { agentMaxTokens, askAgentStream, type DeepSeekUsage } from '@/lib/core/llm/client';
import type { AgentChatResponse } from '@/types/agent';
import { compressHistory, type ChatMessage } from '@/lib/core/agent/memory';
import {
  buildAccountMemoryEntry,
  injectAccountMemory,
} from '@/lib/core/agent/account-memory';
import {
  COMPACT_TRIGGER,
  applyContextPolicy,
  buildCompacted,
  needsThinkingFallback,
  sanitizeHistory,
  splitForCompaction,
  trimHistoryTail,
  type AgentMessage,
} from '@/lib/core/agent/history';
import { parseToolArguments } from '@/lib/core/agent/tool-args';
import { injectProjectRules, sanitizeProjectRules } from '@/lib/core/agent/project-rules';
import { injectGithubContext, type GithubContextInfo } from '@/lib/core/agent/github-context';
import { findGithubLink } from '@/lib/server/github-links';
import { getGithubStatus } from '@/lib/server/github';
import { isFinalToolCallFinish } from '@/lib/core/agent/tool-call-stream';
import { safeCheckRateLimit, getClientKey, isSameOrigin } from '@/lib/server/rate-limit';
import { getSessionUser, GUEST_PLAN } from '@/lib/server/auth';
import {
  budgetExhaustedMessage,
  safeChargeBudget,
  safeReadBudget,
} from '@/lib/server/token-budget';
import { billableTokens, budgetResetSeconds, isBudgetExhausted } from '@/lib/core/agent/budget';
import {
  CONTOUR_IDS,
  TUTOR_ONLY_MESSAGE,
  filterTools,
  getProfile,
  isAgentAvailable,
  isContourId,
  resolveAutonomous,
  withAssignmentPolicy,
} from '@/lib/core/profiles';
import { enforceSystemMessages } from '@/lib/core/profiles/instruction';
import { checkAssignmentRequest } from '@/lib/classes/assignment-logic';
import { AssignmentError, loadAssignmentForAgent } from '@/lib/server/assignments';
import {
  appendAccountMemory,
  isValidSessionId,
  loadAccountMemory,
  loadFacts,
  saveFacts,
  savePlanDigest,
  syncTurnHistory,
} from '@/lib/server/chat-store';

type CompletionUsage = OpenAI.CompletionUsage;

/** Запросов в минуту с одного IP. Роут платный (DeepSeek), поэтому по умолчанию жёстко. */
const RATE_LIMIT = Number(process.env.AGENT_CHAT_RATE_LIMIT ?? 20);
const RATE_WINDOW_MS = 60_000;

let client: OpenAI | null = null;

/** Ленивая инициализация: без DEEPSEEK_API_KEY роут отвечает понятной ошибкой, а не падает на импорте. */
function getDeepSeek(): OpenAI {
  if (!client) {
    const apiKey = process.env.DEEPSEEK_API_KEY;
    if (!apiKey) throw new Error('DEEPSEEK_API_KEY не настроен на сервере');
    client = new OpenAI({ baseURL: 'https://api.deepseek.com', apiKey });
  }
  return client;
}

/** DeepSeek добавляет поля кэша поверх схемы OpenAI — приводим к контракту клиента. */
function toUsageCounters(usage: CompletionUsage | undefined) {
  if (!usage) return { promptTokens: 0, completionTokens: 0, cacheHitTokens: 0, cacheMissTokens: 0 };
  const deepseek = usage as DeepSeekUsage;

  return {
    promptTokens: usage.prompt_tokens,
    completionTokens: usage.completion_tokens,
    cacheHitTokens: deepseek.prompt_cache_hit_tokens ?? 0,
    cacheMissTokens: deepseek.prompt_cache_miss_tokens ?? 0,
  };
}

function toAgentUsage(usage: CompletionUsage | undefined): AgentChatResponse['usage'] {
  if (!usage) return undefined;
  const counters = toUsageCounters(usage);

  return {
    prompt_tokens: counters.promptTokens,
    completion_tokens: counters.completionTokens,
    prompt_cache_hit_tokens: counters.cacheHitTokens,
    prompt_cache_miss_tokens: counters.cacheMissTokens,
  };
}

/**
 * Auto Compact: длинную историю заменяем одним фактом.
 * Ключ LLM живёт только на сервере, поэтому сжатие делает он, а клиент получает
 * готовую сводку и подставляет её в свою историю.
 *
 * Факт уезжает в KV: при следующем сжатии модель видит уже накопленное, поэтому
 * длинная память не вымывается при перезагрузке страницы или смене инстанса.
 */
async function compactIfNeeded(
  messages: AgentMessage[],
  sessionId: string | null,
): Promise<{ messages: AgentMessage[]; compacted?: NonNullable<AgentChatResponse['compacted']> }> {
  if (messages.length <= COMPACT_TRIGGER) return { messages };

  const split = splitForCompaction(messages);
  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!split || !apiKey) return { messages };

  try {
    const facts = sessionId ? await loadFacts(sessionId) : [];
    const summary = await compressHistory(split.dropped as ChatMessage[], apiKey, facts);

    if (sessionId) {
      // Сводка впитала прошлые факты — храним её как единственную актуальную память.
      await saveFacts(sessionId, [summary]);
    }

    return {
      messages: buildCompacted(split.head, summary, split.keep),
      compacted: { summary, droppedCount: split.dropped.length },
    };
  } catch (error: unknown) {
    console.warn('[Agent] Не удалось сжать историю:', error);
    return { messages };
  }
}

/**
 * Сохраняет раунд в облако: память не должна ломать ответ, поэтому ошибки KV
 * только логируются. Без sessionId (старый клиент) история живёт как раньше —
 * на клиенте.
 */
async function persistTurn(
  sessionId: string | null,
  request: AgentMessage[],
  produced: AgentMessage[],
): Promise<void> {
  if (!sessionId) return;

  try {
    await syncTurnHistory(sessionId, [...request, ...produced]);
  } catch (error: unknown) {
    console.warn('[Agent] Не удалось сохранить историю в KV:', error);
  }
}

/**
 * GitHub в динамической части контекста: логин из KV и привязка проекта из
 * `github_links`. Без подключения блок не добавляется, а ошибка KV/БД не должна
 * ломать ответ — агент просто работает как раньше.
 */
async function loadGithubContext(
  user: { id: string } | null,
  sessionId: string | null,
): Promise<GithubContextInfo> {
  if (!user) return { login: null };

  try {
    const status = await getGithubStatus(user.id);
    if (!status.connected || !status.login) return { login: null };

    let repo: string | null = null;
    let branch: string | null = null;
    if (sessionId) {
      try {
        const link = await findGithubLink(user.id, sessionId);
        repo = link?.repo ?? null;
        branch = link?.branch ?? null;
      } catch (error: unknown) {
        console.warn('[Agent] Не удалось прочитать привязку GitHub:', error);
      }
    }

    return { login: status.login, repo, branch };
  } catch (error: unknown) {
    console.warn('[Agent] Не удалось прочитать подключение GitHub:', error);
    return { login: null };
  }
}

/**
 * Итерационная память аккаунта: после завершённого текстового хода кладём
 * компактную запись «запрос → результат → файлы». Ошибка KV не должна ломать
 * ответ пользователю.
 */
async function rememberTurn(
  user: { id: string } | null,
  request: AgentMessage[],
  produced: AgentMessage[],
): Promise<void> {
  if (!user) return;

  const entry = buildAccountMemoryEntry([...request, ...produced]);
  if (!entry) return;

  try {
    await appendAccountMemory(user.id, entry);
  } catch (error: unknown) {
    console.warn('[Agent] Не удалось сохранить память аккаунта:', error);
  }
}

export async function POST(req: Request) {
  if (!isSameOrigin(req)) {
    return NextResponse.json({ error: 'Источник запроса не совпадает с хостом' }, { status: 403 });
  }

  const user = await getSessionUser(req);

  // Лимит запросов в минуту — против абьюза с чужих IP. «Тестировщику» и
  // внутреннему безлимиту он только мешает: один прогон агента — это десятки
  // POST-раундов (`requestAgent` на каждый раунд), поэтому их не считаем.
  const skipRateLimit = user?.plan === 'tester' || user?.plan === 'unlimited';
  if (!skipRateLimit) {
    const limit = await safeCheckRateLimit(getClientKey(req), { limit: RATE_LIMIT, windowMs: RATE_WINDOW_MS });
    if (!limit.ok) {
      return NextResponse.json(
        { error: `Слишком много запросов: не чаще ${RATE_LIMIT} в минуту` },
        { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } },
      );
    }
  }

  // Недельная квота: лимита шагов у агента нет, поэтому деньги стережёт бюджет. Проверяем до вызова модели — иначе отказ стоил бы
  // ещё одного платного запроса. Ключ: аккаунт или IP гостя. KV недоступен →
  // работаем без квоты (`null`), но не без ключа.
  // В режиме задания квота не действует: подписка «вуз/школа» даёт вечную работу
  // над заданиями препода, а границы держат политика файлов и анти-оффтоп.
  const actor = user
    ? { key: `user:${user.id}`, plan: user.plan }
    : { key: `ip:${getClientKey(req)}`, plan: GUEST_PLAN };
  const budgetNow = Date.now();

  try {
    const body = (await req.json()) as {
      history?: unknown;
      sessionId?: unknown;
      contour?: unknown;
      final?: unknown;
      planHash?: unknown;
      assignmentId?: unknown;
      /** Автономный режим: проход по шагам плана без остановок между ними. */
      autonomous?: unknown;
      /** Клиент просит SSE-поток: текст приходит по мере генерации. */
      stream?: unknown;
      /** Правила проекта: AGENTS.md / HARDCODE.md / .codesage/rules.md из корня воркспейса. */
      projectRules?: unknown;
    };

    // Неизвестный контур — ошибка клиента, а не повод молча работать «как получится»:
    // иначе опечатка в devtools тихо лишала бы студента защиты контура.
    if (body.contour !== undefined && body.contour !== null && !isContourId(body.contour)) {
      return NextResponse.json(
        { error: 'Неизвестный контур', allowed: CONTOUR_IDS },
        { status: 400 },
      );
    }

    const baseProfile = getProfile(body.contour);
    const assignmentId = typeof body.assignmentId === 'string' ? body.assignmentId : null;

    // Учебный контур и режим задания класса — территория наставника: агентский
    // роут отвечает отказом до проверки истории и платного вызова модели.
    if (!isAgentAvailable({ contour: baseProfile.id, assignmentId })) {
      return NextResponse.json(
        { error: TUTOR_ONLY_MESSAGE, code: 'tutor_only' },
        { status: 403 },
      );
    }

    // Длинный ход без нового user раньше упирался в 413 и обрывал диалог.
    // Теперь сервер сам берёт свежий безопасный хвост, а Auto Compact ниже
    // ужимает его до рабочего размера.
    const history = sanitizeHistory(trimHistoryTail(body.history));
    if (!history) {
      return NextResponse.json({ error: 'history обязателен: массив сообщений диалога' }, { status: 400 });
    }

    // Режим задания: сервер сам проверяет членство в классе и собирает политику.
    // Клиент присылает только id — разрешения на файлы берутся из БД.
    let assignment: Awaited<ReturnType<typeof loadAssignmentForAgent>> | null = null;

    if (assignmentId) {
      if (!user) {
        return NextResponse.json({ error: 'Режим задания доступен после входа' }, { status: 401 });
      }

      try {
        assignment = await loadAssignmentForAgent(user.id, assignmentId);
      } catch (error: unknown) {
        if (error instanceof AssignmentError) {
          return NextResponse.json(
            { error: error.message, code: error.code },
            { status: error.code === 'not_found' ? 404 : 403 },
          );
        }

        console.error('[Agent] Задание недоступно:', error);
        return NextResponse.json(
          { error: 'База данных недоступна: режим задания временно выключен' },
          { status: 503 },
        );
      }

      // Анти-оффтоп до платного вызова: проверяем последнее сообщение студента.
      const lastUser = [...history].reverse().find((message) => message.role === 'user');
      const verdict = checkAssignmentRequest(
        typeof lastUser?.content === 'string' ? lastUser.content : '',
        { title: assignment.title, description: assignment.description },
      );

      if (!verdict.ok) {
        return NextResponse.json(
          { error: verdict.reason, code: verdict.code },
          { status: 422 },
        );
      }
    }

    if (!assignment) {
      const budget = await safeReadBudget(actor.key, { plan: actor.plan, now: budgetNow });

      if (budget && isBudgetExhausted(budget)) {
        return NextResponse.json(
          { error: budgetExhaustedMessage(budget, budgetNow), budget },
          {
            status: 429,
            headers: { 'Retry-After': String(budgetResetSeconds(budget, budgetNow)) },
          },
        );
      }
    }

    const profile = assignment ? withAssignmentPolicy(baseProfile, assignment.policy) : baseProfile;
    // Автономный режим — свойство контура, а не клиента: в учебном контуре и
    // режиме задания он не включается, даже если флаг пришёл в запросе.
    const autonomous = resolveAutonomous(profile, body.autonomous, Boolean(assignment));

    // Без валидного sessionId работаем как раньше — вся память на клиенте.
    const sessionId = isValidSessionId(body.sessionId) ? body.sessionId : null;

    // Хеш плана — метаданные сессии. В промпт не уходит, поэтому кэш-префикс
    // не меняется, а обновлять план можно на каждом шаге бесплатно.
    if (sessionId && typeof body.planHash === 'string') {
      try {
        await savePlanDigest(sessionId, body.planHash);
      } catch (error: unknown) {
        console.warn('[Agent] Не удалось сохранить хеш плана:', error);
      }
    }

    const prepared = await compactIfNeeded(history, sessionId);

    // ContextPolicy: окно и потолок символов на сообщение. Применяем после
    // сжатия и до enforceSystemMessages: ведущий system-префикс не меняется.
    const policyMessages = applyContextPolicy(prepared.messages);
    // Долгая память аккаунта: что уже делали в прошлых сессиях. Вставляется в
    // хвост перед последним вопросом, поэтому ведущие system-сообщения и
    // кэш-префикс остаются нетронутыми.
    let accountFacts: string[] = [];
    if (user) {
      try {
        accountFacts = await loadAccountMemory(user.id);
      } catch (error: unknown) {
        console.warn('[Agent] Не удалось прочитать память аккаунта:', error);
      }
    }
    // Сервер — единственный источник правды по контуру: system-сообщения из
    // присланной истории (и из KV) заменяются инструкцией профиля, а список
    // инструментов фильтруется. Клиент не может расширить его через devtools.
    const messages = enforceSystemMessages(
      injectAccountMemory(policyMessages, accountFacts),
      profile,
      { autonomous },
    );

    // Правила проекта — динамическая часть: третье system-сообщение после
    // инструкции контура. Кэш-префикс (сообщение №1) остаётся нетронутым.
    const withRules = injectProjectRules(messages, sanitizeProjectRules(body.projectRules));
    // GitHub — тоже динамика: логин из KV и привязка проекта из `github_links`.
    // Агент знает свой `@login` с первого раунда и не спрашивает owner у
    // пользователя (раньше придумывал чужой owner и получал 404).
    const withGithub = injectGithubContext(withRules, await loadGithubContext(user, sessionId));
    const tools = filterTools(ideTools, profile);
    // Старая история без reasoning_content в thinking-режиме может дать 400:
    // на этот раунд честно выключаем thinking, а не роняем диалог.
    const thinkingDisabled = needsThinkingFallback(messages);

    // Отчёт после исчерпания раундов: инструменты запрещены, чтобы последний
    // (уже оплаченный) запрос гарантированно вернул текст, а не новый tool_call.
    const isFinal = body.final === true;

    // Стрим агента: тот же платный раунд, но текст уходит SSE-событиями.
    // Квота списывается ровно один раз — после `usage`, а не на каждом чанке;
    // при обрыве соединения уже полученный `usage` всё равно учитывается.
    if (body.stream === true) {
      const encoder = new TextEncoder();
      const readable = new ReadableStream({
        async start(controller) {
          const send = (event: string, data: unknown) => {
            try {
              controller.enqueue(
                encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
              );
            } catch {
              // Клиент закрыл соединение: поток модели уже отменён через signal.
            }
          };

          try {
            const result = await askAgentStream(
              withGithub as OpenAI.Chat.ChatCompletionMessageParam[],
              tools,
              {
                final: isFinal,
                signal: req.signal,
                thinkingDisabled,
                onText: (text) => send('message', { text }),
                onReasoning: (text) => send('reasoning', { text }),
              },
            );

            let budget: AgentChatResponse['budget'] | undefined;

            if (result.usage) {
              const counters = {
                promptTokens: result.usage.prompt_tokens ?? 0,
                completionTokens: result.usage.completion_tokens ?? 0,
                cacheHitTokens: result.usage.prompt_cache_hit_tokens ?? 0,
                cacheMissTokens: result.usage.prompt_cache_miss_tokens ?? 0,
              };

              send('usage', {
                prompt_tokens: counters.promptTokens,
                completion_tokens: counters.completionTokens,
                prompt_cache_hit_tokens: counters.cacheHitTokens,
                prompt_cache_miss_tokens: counters.cacheMissTokens,
              });

              if (!assignment) {
                const charged = await safeChargeBudget(
                  actor.key,
                  billableTokens(counters),
                  { plan: actor.plan },
                );
                if (charged) {
                  budget = charged;
                  send('budget', charged);
                }
              }
            }

            if (prepared.compacted) send('compacted', prepared.compacted);

            if (result.reasoningLimitHit) send('reasoning_limit', {});
            if (result.loopDetected) {
              send('loop_detected', {
                kind: result.loopDetected,
                message: result.loopMessage,
              });
            }
            if (result.truncated) send('truncated', {});

            // Вызовы зацикленного раунда не отдаём и не сохраняем: раннер их не
            // исполнит, а assistant(tool_calls) без результатов в KV сломал бы
            // следующий запрос (DeepSeek ждёт tool-сообщение на каждый вызов).
            if (result.toolCalls.length > 0 && !result.loopDetected) {
              const producedCalls = result.toolCalls.map((call) => ({
                id: call.id,
                type: 'function' as const,
                function: {
                  name: call.name,
                  // Битый JSON не отправляем модели обратно: аргументы станут
                  // валидным {}, а ошибку она увидит в tool_result.
                  arguments: call.argumentError ? '{}' : JSON.stringify(call.args),
                },
              }));

              await persistTurn(sessionId, history, [
                {
                  role: 'assistant',
                  content: result.content || null,
                  tool_calls: producedCalls,
                  ...(result.reasoningContent
                    ? { reasoning_content: result.reasoningContent }
                    : {}),
                },
              ]);

              // В SSE уходят полные args (и rawArgs/argumentError для битого
              // JSON): по логу видно, что именно прислала модель.
              send('tool_calls', { toolCalls: result.toolCalls });
            } else if (result.reasoningLimitHit || result.loopDetected || result.truncated) {
              // Рассуждение оборвано до действия, поток зациклился или ответ
              // оборван по лимиту вывода: не сохраняем неполный ход.
            } else if (result.content || !result.aborted) {
              const produced: AgentMessage = {
                role: 'assistant',
                content: result.content,
                ...(result.reasoningContent
                  ? { reasoning_content: result.reasoningContent }
                  : {}),
              };
              await persistTurn(sessionId, history, [produced]);
              await rememberTurn(user, history, [produced]);
            }

            send('done', {
              aborted: result.aborted,
              ...(result.reasoningLimitHit ? { reasoningLimitHit: true } : {}),
              ...(result.loopDetected ? { loopDetected: result.loopDetected } : {}),
              ...(result.loopMessage ? { loopMessage: result.loopMessage } : {}),
              ...(result.truncated ? { truncated: true } : {}),
              ...(budget ? { budget } : {}),
            });
          } catch (error: unknown) {
            console.error('[Agent Stream Error]:', error);
            send('error', {
              message: error instanceof Error ? error.message : 'Ошибка потока',
            });
          } finally {
            try {
              controller.close();
            } catch {
              // Поток уже закрыт клиентом.
            }
          }
        },
      });

      return new Response(readable, {
        headers: {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
        },
      });
    }

    const response = await getDeepSeek().chat.completions.create({
      model: 'deepseek-flash',
      messages: withGithub as OpenAI.Chat.ChatCompletionMessageParam[],
      tools,
      tool_choice: isFinal ? 'none' : 'auto',
      temperature: 0.1,
      max_tokens: agentMaxTokens(),
      ...(thinkingDisabled ? { thinking: { type: 'disabled' as const } } : {}),
    } as OpenAI.Chat.ChatCompletionCreateParamsNonStreaming & {
      thinking?: { type: 'disabled' };
    });

    const choice = response.choices[0];
    const finishReason = choice.finish_reason;
    const truncated = finishReason === 'length';
    const message = choice.message as OpenAI.Chat.ChatCompletionMessage & {
      reasoning_content?: string | null;
    };

    // Списываем фактический расход этого раунда: в квоту идут промахи кэша и
    // ответ модели, попадания в кэш не считаются (они в 50 раз дешевле).
    // В режиме задания расход не списываем: задания вуза/школы без лимита.
    const charged = assignment
      ? null
      : await safeChargeBudget(actor.key, billableTokens(toUsageCounters(response.usage)), {
          plan: actor.plan,
        });
    const budgetField = charged ? { budget: charged } : {};

    // Обрыв по лимиту вывода: не отдаём модель-вызов и не сохраняем неполный
    // ход. Раннер попросит разбить большой вызов на части.
    if (truncated) {
      return NextResponse.json({
        type: 'text',
        content: '',
        truncated: true,
        ...(prepared.compacted ? { compacted: prepared.compacted } : {}),
        usage: toAgentUsage(response.usage),
        ...budgetField,
      } satisfies AgentChatResponse);
    }

    // Если модель хочет вызвать инструменты. Валидируем только финальный
    // ответ: finish_reason должен быть tool_calls (null — совместимость с
    // провайдерами, которые его не присылают).
    if (
      message.tool_calls &&
      message.tool_calls.length > 0 &&
      isFinalToolCallFinish(finishReason)
    ) {
      const toolCalls: NonNullable<AgentChatResponse['toolCalls']> = [];

      for (const call of message.tool_calls) {
        if (call.type !== 'function') continue;
        const parsed = parseToolArguments(call.function.arguments);
        toolCalls.push({
          id: call.id,
          name: call.function.name,
          args: parsed.args,
          ...(parsed.ok ? {} : { rawArgs: parsed.raw, argumentError: parsed.error }),
        });
      }

      if (toolCalls.length > 0) {
        // В память кладём ответ модели: на следующем раунде tool-сообщения
        // должны ссылаться на настоящий tool_call_id. Битый JSON заменяем на
        // {}, чтобы не отправить провайдеру заведомо невалидный вызов.
        const producedCalls = toolCalls.map((call) => ({
          id: call.id,
          type: 'function' as const,
          function: {
            name: call.name,
            arguments: call.argumentError ? '{}' : JSON.stringify(call.args),
          },
        }));

        await persistTurn(sessionId, history, [
          {
            role: 'assistant',
            content: message.content ?? null,
            tool_calls: producedCalls,
            ...(typeof message.reasoning_content === 'string' && message.reasoning_content
              ? { reasoning_content: message.reasoning_content }
              : {}),
          },
        ]);

        return NextResponse.json({
          type: 'tool_calls',
          toolCalls,
          ...(prepared.compacted ? { compacted: prepared.compacted } : {}),
          usage: toAgentUsage(response.usage),
          ...budgetField,
        } satisfies AgentChatResponse);
      }
    }

    // Если просто текст
    const content = message.content || '';
    const producedText: AgentMessage = {
      role: 'assistant',
      content,
      ...(typeof message.reasoning_content === 'string' && message.reasoning_content
        ? { reasoning_content: message.reasoning_content }
        : {}),
    };
    await persistTurn(sessionId, history, [producedText]);
    await rememberTurn(user, history, [producedText]);

    return NextResponse.json({
      type: 'text',
      content,
      ...(typeof message.reasoning_content === 'string' && message.reasoning_content.length > 0
        ? { reasoning: message.reasoning_content }
        : {}),
      ...(prepared.compacted ? { compacted: prepared.compacted } : {}),
      // DeepSeek добавляет поля кэша поверх схемы OpenAI
      usage: toAgentUsage(response.usage),
      ...budgetField,
    } satisfies AgentChatResponse);
  } catch (error: unknown) {
    console.error('[Agent API Error]:', error);
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

