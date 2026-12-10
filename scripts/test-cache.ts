import dotenv from 'dotenv';
import path from 'path';

// Загружаем переменные окружения ДО всех остальных импортов
dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });

import { processProject } from '../src/lib/core/pipeline';
import { askMentor } from '../src/lib/core/llm/client';

async function main() {
  if (!process.env.DEEPSEEK_API_KEY) {
    console.error('❌ ОШИБКА: DEEPSEEK_API_KEY не найден!');
    process.exit(1);
  }
  console.log('✅ Ключ API успешно загружен.');

  // Чистый тестовый проект
  const project = {
    files: [
      { 
        path: 'src/utils.ts', 
        content: 'export function add(a: number, b: number) { return a + b; }' 
      },
      { 
        path: 'src/index.ts', 
        content: 'import { add } from "./utils"; console.log(add(1, 2));' 
      },
    ],
    policyMd: '# Политика\nНе отправлять ключи.',
  };

  // Обработка проекта (Парсинг + Маскировка + Сборка контекста)
  const result = await processProject(project);
  
  if (result.blocked || !result.payload) {
    console.error('❌ Проект заблокирован:', result.blockReason);
    return;
  }

  console.log(`\n--- Скелет собран. Размер кэш-префикса: ${result.payload.cachePrefix.length} символов (~${Math.ceil(result.payload.cachePrefix.length / 4)} токенов)`);

  const SAME_MESSAGE = 'Привет! Проанализируй структуру проекта.';

  try {
    // ==========================================
    // ЗАПРОС 1: Создаём кэш (Cache Miss)
    // ==========================================
    console.log('\n[1] Отправляем первый запрос (ожидаем Cache Miss)...');
    const res1 = await askMentor(result.payload, null, SAME_MESSAGE);
    console.log('📊 Токены (1):', res1.usage);

    console.log('\n⏳ Ждём 3 секунды для записи кэша...');
    await new Promise(resolve => setTimeout(resolve, 3000));

    // ==========================================
    // ЗАПРОС 2: Проверяем кэш (Cache Hit)
    // ==========================================
    console.log('\n[2] Отправляем второй запрос (ожидаем Cache Hit)...');
    const res2 = await askMentor(result.payload, null, SAME_MESSAGE);
    console.log('📊 Токены (2):', res2.usage);

    // ==========================================
    // ИТОГ
    // ==========================================
    if (res2.usage.cacheHitTokens > 0) {
      console.log('\n🎉 УСПЕХ! Кэш DeepSeek работает. Экономика подтверждена.');
      console.log(`Кэш съел ${res2.usage.cacheHitTokens} токенов из ${res2.usage.promptTokens} входа.`);
    } else {
      console.log('\n⚠️ Кэш не сработал. Возможно, префикс слишком короткий или изменился.');
    }

  } catch (error: unknown) {
    console.error('\n❌ Ошибка при запросе к LLM:', error instanceof Error ? error.message : error);
  }
}

main().catch(console.error);