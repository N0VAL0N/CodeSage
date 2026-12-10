import Database from 'better-sqlite3';

export function getDb(dbPath?: string): Database.Database {
  const db = new Database(dbPath || ':memory:');
  
  if (dbPath) {
    db.pragma('journal_mode = WAL');
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS plan_steps (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      seq INTEGER NOT NULL,
      title TEXT NOT NULL,
      instruction TEXT NOT NULL,
      type TEXT NOT NULL,
      status TEXT NOT NULL,
      result TEXT,
      tokens_used INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_session ON plan_steps(session_id);

    -- chat_history и agent_memory переехали в KV (Upstash/Redis): файл SQLite
    -- в serverless не переживает перезапуск функции. См. src/lib/server/chat-store.ts
  `);

  return db;
}