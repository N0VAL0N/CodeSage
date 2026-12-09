import Database from 'better-sqlite3';

/**
 * Инициализирует локальную БД для хранения планов сессий.
 * Для MVP храним в памяти или в локальном файле.
 */
export function getDb(dbPath?: string): Database.Database {
  const db = new Database(dbPath || ':memory:');
  
  // Включаем WAL для лучшей производительности (если файл)
  if (dbPath) {
    db.pragma('journal_mode = WAL');
  }

  // Создаём таблицу, если её нет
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
  `);

  return db;
}