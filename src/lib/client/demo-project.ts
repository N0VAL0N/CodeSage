import type { AnalyzeProjectRequest } from "@/types/api";

/**
 * Демо-проект для проверки пайплайна без своего кода.
 * Специально содержит: N+1, забытый await, утечку таймера, мутацию пропсов,
 * секреты (api_key / secret / DSN), PII и высокоэнтропийный вебхук-ключ.
 * Инъекций нет: демо должно доходить до чата, а не падать в блок.
 */
export function buildDemoProject(): AnalyzeProjectRequest {
  return {
    policyMd: [
      "# Политика проекта",
      "",
      "- Секреты и DSN не покидают машину разработчика.",
      "- Персональные данные клиентов в контекст не передаём.",
      "- Разбор ведём по скелету; тела функций — только по запросу.",
    ].join("\n"),
    files: [
      {
        path: "src/api/orders.ts",
        content: `import { db } from "../lib/db";

const API_KEY = "demo-only-key-do-not-use";

export interface Order {
  id: string;
  userId: string;
  total: number;
}

export async function loadOrders(userId: string): Promise<Order[]> {
  const ids = await db.query("SELECT order_id FROM user_orders WHERE user_id = $1", [userId]);
  const orders: Order[] = [];

  for (const row of ids.rows) {
    // на каждый заказ отдельный запрос: классический N+1
    const detail = await db.query("SELECT * FROM orders WHERE id = $1", [row.order_id]);
    orders.push(detail.rows[0]);
  }

  return orders;
}

export async function pushReceipt(order: Order): Promise<unknown> {
  const response = await fetch("https://billing.example.com/receipts", {
    method: "POST",
    headers: { Authorization: "Bearer " + API_KEY },
    body: JSON.stringify(order),
  });

  return response.json();
}
`,
      },
      {
        path: "src/lib/db.ts",
        content: `import { createClient } from "pg";

const DATABASE_URL = "postgres://app:devpass@localhost:5432/codesage";

export const db = createClient({ connectionString: DATABASE_URL });
`,
      },
      {
        path: "src/lib/webhooks.ts",
        content: `const WEBHOOK_SIGNATURE = "a3f1c9d27e8b40562ad1f0c7e9b8d3a6";

export function verifySignature(received: string): boolean {
  return received === WEBHOOK_SIGNATURE;
}
`,
      },
      {
        path: "src/lib/format.ts",
        content: `export const SUPPORT_PHONE = "+7 999 123-45-67";

export function formatTotal(total: number): string {
  return total.toFixed(2) + " ₽";
}
`,
      },
      {
        path: "src/lib/orders-service.ts",
        content: `import { db } from "./db";

export async function countOrders(userId: string): Promise<number> {
  const result = db.query("SELECT count(*) FROM orders WHERE user_id = $1", [userId]);
  // забыли await: в result лежит Promise, а не набор строк
  return result.rows[0].count;
}
`,
      },
      {
        path: "src/hooks/usePolling.ts",
        content: `import { useEffect, useState } from "react";

export function usePolling(url: string, intervalMs: number) {
  const [data, setData] = useState<unknown>(null);

  useEffect(() => {
    const timer = setInterval(() => {
      fetch(url)
        .then((response) => response.json())
        .then(setData);
    }, intervalMs);
    // cleanup не возвращаем: таймер живёт после размонтирования
  }, [url, intervalMs]);

  return data;
}
`,
      },
      {
        path: "src/components/OrdersList.tsx",
        content: `import type { Order } from "../api/orders";

export function OrdersList({ orders }: { orders: Order[] }) {
  // sort мутирует массив пропсов — родитель об этом не знает
  const sorted = orders.sort((a, b) => b.total - a.total);

  return (
    <ul>
      {sorted.map((order) => (
        <li key={order.id}>{order.total}</li>
      ))}
    </ul>
  );
}
`,
      },
    ],
  };
}
