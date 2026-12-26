import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import * as schema from "./schema";

/**
 * Клиент Neon создаётся лениво.
 *
 * `neon()` бросает исключение на пустом URL, а модуль импортируется и во время
 * `next build` (роуты собираются статически), где `DATABASE_URL` может быть не
 * задан. Поэтому креденшелы читаем в момент первого запроса, а не на импорте —
 * как в `src/lib/server/kv.ts` и `src/lib/core/llm/client.ts`.
 */
function createDb() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      "DATABASE_URL не задан: аккаунты, классы и лицензии недоступны (проверь .env.local и env на Vercel)",
    );
  }

  return drizzle(neon(url), { schema });
}

export type Database = ReturnType<typeof createDb>;

let instance: Database | undefined;

export function getDb(): Database {
  if (!instance) instance = createDb();
  return instance;
}
