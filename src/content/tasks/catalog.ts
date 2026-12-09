import { assert, assertEqual } from "@/content/tasks/assert";
import type { Task } from "@/content/tasks/types";

const usersWithOrders: Task = {
  id: "n-plus-one-orders",
  title: "Список пользователей с заказами",
  category: "n-plus-one",
  severity: "critical",
  minutes: 25,
  summary:
    "Функция собирает пользователей и их заказы, но ходит в хранилище дважды на каждую запись. На 50 пользователях это 100 запросов вместо двух.",
  symptom:
    "Страница списка открывается 3–4 секунды, в логах хранилища — сотня одинаковых запросов на один рендер.",
  entryFile: "orders.js",
  exports: ["loadUsersWithOrders"],
  files: [
    {
      path: "orders.js",
      language: "javascript",
      content: `// store: { findUser(id), findOrders(userId), findUsers(ids), findOrdersForUsers(ids) }
export async function loadUsersWithOrders(ids, store) {
  const result = [];

  for (const id of ids) {
    const user = await store.findUser(id);
    const orders = await store.findOrders(id);
    result.push({ id: user.id, name: user.name, orders });
  }

  return result;
}
`,
    },
  ],
  cases: [
    {
      name: "не ходит в хранилище по одному",
      run: async (module) => {
        const { calls, store } = makeStore();
        const load = module.loadUsersWithOrders as LoadUsers;
        await load([1, 2], store);

        assert(calls.findUser === 0, "findUser вызывается на каждого пользователя");
        assert(calls.findOrders === 0, "findOrders вызывается на каждого пользователя");
      },
    },
    {
      name: "использует пакетные методы",
      run: async (module) => {
        const { calls, store } = makeStore();
        const load = module.loadUsersWithOrders as LoadUsers;
        await load([1, 2], store);

        assertEqual(calls.findUsers, 1, "ожидался один вызов findUsers");
        assertEqual(calls.findOrdersForUsers, 1, "ожидался один вызов findOrdersForUsers");
      },
    },
    {
      name: "склеивает заказы с пользователями",
      run: async (module) => {
        const { store } = makeStore();
        const load = module.loadUsersWithOrders as LoadUsers;
        const result = await load([1, 2], store);

        assertEqual(
          result,
          [
            { id: 1, name: "Аня", orders: [{ id: 11, userId: 1, total: 100 }] },
            { id: 2, name: "Борис", orders: [] },
          ],
          "неверная структура результата",
        );
      },
    },
  ],
  hints: [
    "Сколько обращений к хранилищу делает цикл при 50 пользователях?",
    "В описании store есть методы, которые принимают список id. Чем они отличаются от методов на один id?",
    "Заказы возвращаются плоским списком — как понять, какому пользователю принадлежит заказ?",
  ],
  question: "Сколько запросов к хранилищу делает эта функция при 50 пользователях?",
};

const missingAwait: Task = {
  id: "missing-await",
  title: "Средняя цена считается как NaN",
  category: "async",
  severity: "critical",
  minutes: 15,
  summary:
    "Функция загружает цены и сразу обращается к ним как к обычному объекту. Промис не разворачивается, сумма превращается в NaN.",
  symptom:
    "На дашборде «средний чек: NaN» — тесты на расчёт проходят, потому что проверяют только отсутствие ошибок.",
  entryFile: "prices.js",
  exports: ["averagePrice"],
  files: [
    {
      path: "prices.js",
      language: "javascript",
      content: `// loadPrices(ids) возвращает Promise<Record<number, number>>
export async function averagePrice(products, loadPrices) {
  const prices = loadPrices(products.map((product) => product.id));
  let sum = 0;

  for (const product of products) {
    sum += prices[product.id];
  }

  return sum / products.length;
}
`,
    },
  ],
  cases: [
    {
      name: "возвращает число",
      run: async (module) => {
        const average = module.averagePrice as AveragePrice;
        const result = await average(products, loadPrices);

        assert(typeof result === "number", "результат не число");
        assert(Number.isFinite(result), "результат NaN или Infinity");
      },
    },
    {
      name: "считает среднюю цену",
      run: async (module) => {
        const average = module.averagePrice as AveragePrice;
        const result = await average(products, loadPrices);

        assertEqual(result, 300, "неверная средняя цена");
      },
    },
    {
      name: "загружает цены один раз",
      run: async (module) => {
        let loads = 0;
        const load = async (ids: number[]) => {
          loads += 1;
          return loadPrices(ids);
        };
        const average = module.averagePrice as AveragePrice;
        await average(products, load);

        assertEqual(loads, 1, "цены запрашиваются больше одного раза");
      },
    },
  ],
  hints: [
    "Что именно возвращает loadPrices — и что лежит в переменной prices?",
    "Почему сложение промиса с числом не падает, а даёт NaN?",
    "Кто должен дождаться результата: вызывающий код или сама функция?",
  ],
  question: "Что лежит в переменной prices сразу после вызова loadPrices?",
};

type LoadUsers = (
  ids: number[],
  store: ReturnType<typeof makeStore>["store"],
) => Promise<unknown>;

type AveragePrice = (
  products: { id: number }[],
  loadPrices: (ids: number[]) => Promise<Record<number, number>>,
) => Promise<number>;

const products = [{ id: 1 }, { id: 2 }, { id: 3 }];

const loadPrices = async (ids: number[]) => {
  const table: Record<number, number> = { 1: 100, 2: 200, 3: 600 };
  const result: Record<number, number> = {};

  for (const id of ids) {
    result[id] = table[id];
  }

  return result;
};

function makeStore() {
  const calls = { findUser: 0, findOrders: 0, findUsers: 0, findOrdersForUsers: 0 };
  const users = [
    { id: 1, name: "Аня" },
    { id: 2, name: "Борис" },
  ];
  const orders = [{ id: 11, userId: 1, total: 100 }];

  const store = {
    findUser: async (id: number) => {
      calls.findUser += 1;
      return users.find((user) => user.id === id);
    },
    findOrders: async (userId: number) => {
      calls.findOrders += 1;
      return orders.filter((order) => order.userId === userId);
    },
    findUsers: async (ids: number[]) => {
      calls.findUsers += 1;
      return ids.map((id) => users.find((user) => user.id === id));
    },
    findOrdersForUsers: async (ids: number[]) => {
      calls.findOrdersForUsers += 1;
      return orders.filter((order) => ids.includes(order.userId));
    },
  };

  return { calls, store };
}

const timerLeak: Task = {
  id: "timer-leak",
  title: "Опрос остаётся жить после закрытия",
  category: "leak",
  severity: "major",
  minutes: 20,
  summary:
    "Функция создаёт интервал и не отдаёт способ его остановить. Компонент размонтируется, интервал продолжает тикать и держит замыкание.",
  symptom:
    "После десяти переходов между страницами приложение начинает тормозить, в консоли — повторяющиеся запросы с старыми данными.",
  entryFile: "poller.js",
  exports: ["createPoller"],
  files: [
    {
      path: "poller.js",
      language: "javascript",
      content: `// timers: { setInterval(fn, ms) -> id, clearInterval(id) }
export function createPoller(timers, tick, intervalMs) {
  const id = timers.setInterval(tick, intervalMs);

  return { id };
}
`,
    },
  ],
  cases: [
    {
      name: "возвращает способ остановки",
      run: (module) => {
        const { api } = makeTimers();
        const create = module.createPoller as CreatePoller;
        const poller = create(api, () => {}, 1000);

        assert(typeof poller.stop === "function", "у результата нет метода stop");
      },
    },
    {
      name: "очищает таймер по stop()",
      run: (module) => {
        const { api, cleared } = makeTimers();
        const create = module.createPoller as CreatePoller;
        const poller = create(api, () => {}, 1000);
        poller.stop();

        assertEqual(cleared, [1], "таймер не очищен");
      },
    },
    {
      name: "не тикает после stop()",
      run: (module) => {
        const { api, fire } = makeTimers();
        let ticks = 0;
        const create = module.createPoller as CreatePoller;
        const poller = create(api, () => {
          ticks += 1;
        }, 1000);

        fire();
        fire();
        poller.stop();
        fire();

        assertEqual(ticks, 2, "после остановки таймер продолжает срабатывать");
      },
    },
  ],
  hints: [
    "Что произойдёт с интервалом, когда компонент, который его создал, исчезнет со страницы?",
    "Кто отвечает за очистку: тот, кто создал таймер, или тот, кто его использует?",
    "Что из переданного timers нужно вызвать и с каким аргументом?",
  ],
  question: "Кто остановит этот интервал, когда он станет не нужен?",
};

const inputMutation: Task = {
  id: "mutation-sort",
  title: "Сортировка меняет входной массив",
  category: "state",
  severity: "major",
  minutes: 20,
  summary:
    "Функция сортирует массив «на месте» и возвращает имена. Вызывающий код получает испорченное состояние — порядок, на который он рассчитывал.",
  symptom:
    "После вызова фильтра таблица клиентов перестаёт возвращаться к исходному порядку, хотя фильтр «сбросили».",
  entryFile: "customers.js",
  exports: ["topCustomers"],
  files: [
    {
      path: "customers.js",
      language: "javascript",
      content: `export function topCustomers(customers, limit) {
  customers.sort((a, b) => b.total - a.total);
  return customers.slice(0, limit).map((customer) => customer.name.trim());
}
`,
    },
  ],
  cases: [
    {
      name: "не меняет входной массив",
      run: (module) => {
        const top = module.topCustomers as TopCustomers;
        const customers = makeCustomers();
        top(customers, 2);

        assertEqual(
          customers.map((customer) => customer.name),
          [" Борис ", "Аня"],
          "входной массив изменился",
        );
      },
    },
    {
      name: "возвращает топ по сумме",
      run: (module) => {
        const top = module.topCustomers as TopCustomers;
        const result = top(makeCustomers(), 2);

        assertEqual(result, ["Аня", "Борис"], "неверный топ клиентов");
      },
    },
    {
      name: "убирает пробелы в именах",
      run: (module) => {
        const top = module.topCustomers as TopCustomers;
        const result = top([{ name: "  Вера  ", total: 5 }], 1);

        assertEqual(result, ["Вера"], "имя не обрезано");
      },
    },
  ],
  hints: [
    "Какие методы массива меняют исходный массив, а какие возвращают новый?",
    "Что вернёт вызывающий код, если ему нужно исходное состояние после фильтрации?",
    "Где именно происходит обрезка пробелов — до сортировки или после?",
  ],
  question: "Что случится с массивом вызывающего кода после вызова этой функции?",
};

type CreatePoller = (
  timers: ReturnType<typeof makeTimers>["api"],
  tick: () => void,
  intervalMs: number,
) => { id: number; stop: () => void };

type TopCustomers = (customers: { name: string; total: number }[], limit: number) => string[];

function makeCustomers() {
  return [
    { name: " Борис ", total: 50 },
    { name: "Аня", total: 100 },
  ];
}

function makeTimers() {
  const cleared: number[] = [];
  const intervals = new Map<number, { tick: () => void; intervalMs: number }>();
  let nextId = 1;

  const api = {
    setInterval: (tick: () => void, intervalMs: number) => {
      const id = nextId;
      nextId += 1;
      intervals.set(id, { tick, intervalMs });
      return id;
    },
    clearInterval: (id: number) => {
      cleared.push(id);
      intervals.delete(id);
    },
  };

  const fire = () => {
    for (const interval of intervals.values()) {
      interval.tick();
    }
  };

  return { api, cleared, fire };
}

export const tasks: Task[] = [usersWithOrders, missingAwait, timerLeak, inputMutation];



