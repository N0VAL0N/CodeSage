import OpenAI from 'openai';

/**
 * Память агента.
 *
 * Раньше история и факты лежали в SQLite, но файл базы не переживает перезапуск
 * serverless-функции — в проде это был мёртвый код. Теперь короткая и длинная
 * память живут в KV (см. src/lib/server/chat-store.ts), а здесь остаётся только
 * сжатие длинного диалога в один факт: оно требует LLM-ключа и потому серверное.
 */

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: Array<{
    id: string;
    type: 'function';
    function: { name: string; arguments: string };
  }>;
  tool_call_id?: string;
}

/**
 * Сжимает историю сообщений в один короткий факт.
 *
 * knownFacts — длинная память сессии: модель получает уже накопленное и не
 * теряет его при повторном сжатии (иначе старые решения вымывались бы).
 */
export async function compressHistory(
  history: ChatMessage[],
  apiKey: string,
  knownFacts: readonly string[] = [],
): Promise<string> {
  const deepseek = new OpenAI({ baseURL: 'https://api.deepseek.com', apiKey });

  const dialogue = history
    .filter((message) => message.role === 'user' || message.role === 'assistant')
    .map((message) => `${message.role}: ${message.content}`)
    .join('\n');

  const memory =
    knownFacts.length > 0
      ? `Уже известно о проекте:\n${knownFacts.map((fact) => `- ${fact}`).join('\n')}\n\n`
      : '';

  const response = await deepseek.chat.completions.create({
    model: 'deepseek-flash',
    messages: [
      {
        role: 'system',
        content:
          'Сожми диалог и уже известные факты в один короткий факт (до 20 слов). ' +
          'Что уже сделано и что решено? Без вступлений и без списков.',
      },
      { role: 'user', content: `${memory}${dialogue}` },
    ],
    max_tokens: 80,
    temperature: 0.1,
  });

  return response.choices[0].message.content?.trim() || 'Выполнены действия по плану.';
}
