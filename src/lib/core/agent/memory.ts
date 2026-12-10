import OpenAI from 'openai';
import type Database from 'better-sqlite3';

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

/** Строка таблицы chat_history в том виде, в котором её отдаёт SQLite. */
interface ChatHistoryRow {
  role: ChatMessage['role'];
  content: string | null;
  tool_calls: string | null;
  tool_call_id: string | null;
}

/**
 * Сохраняет сообщение в историю чата.
 */
export function saveChatMessage(db: Database.Database, sessionId: string, msg: ChatMessage) {
  const stmt = db.prepare(`
    INSERT INTO chat_history (session_id, role, content, tool_calls, tool_call_id)
    VALUES (?, ?, ?, ?, ?)
  `);
  stmt.run(
    sessionId,
    msg.role,
    msg.content,
    msg.tool_calls ? JSON.stringify(msg.tool_calls) : null,
    msg.tool_call_id || null
  );
}

/**
 * Достает последние N сообщений из истории (Краткосрочная память).
 */
export function getRecentHistory(db: Database.Database, sessionId: string, limit: number = 10): ChatMessage[] {
  const stmt = db.prepare(`
    SELECT role, content, tool_calls, tool_call_id 
    FROM chat_history 
    WHERE session_id = ? 
    ORDER BY id DESC 
    LIMIT ?
  `);
  const rows = stmt.all(sessionId, limit) as ChatHistoryRow[];
  
  // Возвращаем в хронологическом порядке (от старых к новым)
  return rows.reverse().map(r => ({
    role: r.role,
    content: r.content,
    tool_calls: r.tool_calls ? (JSON.parse(r.tool_calls) as ChatMessage['tool_calls']) : undefined,
    tool_call_id: r.tool_call_id || undefined,
  }));
}

/**
 * Сохраняет сжатый факт в долгосрочную память.
 */
export function saveMemoryFact(db: Database.Database, sessionId: string, fact: string) {
  const id = crypto.randomUUID();
  db.prepare(`INSERT INTO agent_memory (id, session_id, fact) VALUES (?, ?, ?)`).run(id, sessionId, fact);
}

/**
 * Достает все факты для сессии.
 */
export function getMemoryFacts(db: Database.Database, sessionId: string): string[] {
  const stmt = db.prepare(`SELECT fact FROM agent_memory WHERE session_id = ? ORDER BY created_at ASC`);
  return (stmt.all(sessionId) as { fact: string }[]).map(r => r.fact);
}

/**
 * Сжимает историю сообщений в один короткий факт.
 */
export async function compressHistory(history: ChatMessage[], apiKey: string): Promise<string> {
  const deepseek = new OpenAI({ baseURL: 'https://api.deepseek.com', apiKey });
  
  const textToCompress = history
    .filter(m => m.role === 'user' || m.role === 'assistant')
    .map(m => `${m.role}: ${m.content}`)
    .join('\n');

  const response = await deepseek.chat.completions.create({
    model: 'deepseek-flash',
    messages: [
      { role: 'system', content: 'Сожми этот диалог в один короткий факт (до 20 слов). Что уже было сделано или решено?' },
      { role: 'user', content: textToCompress }
    ],
    max_tokens: 50,
    temperature: 0.1,
  });

  return response.choices[0].message.content || 'Выполнены действия по плану.';
}