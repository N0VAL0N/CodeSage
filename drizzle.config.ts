import { defineConfig } from "drizzle-kit";
import * as dotenv from "dotenv";

// Загружаем переменные из .env.local (Vercel скачает их туда)
dotenv.config({ path: ".env.local" });

if (!process.env.DATABASE_URL) {
  throw new Error("❌ DATABASE_URL не найден в .env.local");
}

export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "./drizzle", // Папка для файлов миграций
  dialect: "postgresql", // Neon — это Postgres
  dbCredentials: {
    url: process.env.DATABASE_URL,
  },
  verbose: true,
  strict: true,
});