import { describe, it, expect } from 'vitest';
import { parseSource } from '../../parser/parser';
import { extractModule } from '../extractor';
import { formatSkeleton } from '../formatter';
import type { Skeleton } from '../../types';

describe('extractModule', () => {
  it('извлекает импорты, экспорты и функции из TS', async  () => {
    const source = `
      import { useState } from 'react';
      import axios from 'axios';

      export function add(a: number, b: number): number {
        return a + b;
      }

      export const fetchData = async (url: string) => {
        return axios.get(url);
      };

      export default function App() {
        return null;
      }
    `;

    const parsed = await parseSource('utils.ts', source);
    const mod = extractModule(parsed);

    expect(mod.imports).toEqual(['react', 'axios']);
    expect(mod.exports).toContain('add');
    expect(mod.exports).toContain('fetchData');
    expect(mod.exports).toContain('default');
    expect(mod.functions.map((f) => f.name).sort()).toEqual([
      'App',
      'add',
      'fetchData',
    ]);
    const fetchFn = mod.functions.find((f) => f.name === 'fetchData');
    expect(fetchFn?.isAsync).toBe(true);
  });

  it('извлекает классы и интерфейсы', async  () => {
    const source = `
      export interface User {
        id: string;
        name: string;
      }

      export type Role = 'admin' | 'user';

      export class UserService {
        getUser(id: string) {}
      }
    `;

    const parsed = await parseSource('service.ts', source);
    const mod = extractModule(parsed);

    expect(mod.interfaces).toEqual(['User', 'Role']);
    expect(mod.classes).toEqual(['UserService']);
  });

  it('извлекает функции из React-компонента с TSX', async  () => {
    const source = `
      import React from 'react';

      export function Header({ title }: { title: string }) {
        return <h1>{title}</h1>;
      }
    `;

    const parsed = await parseSource('Header.tsx', source);
    const mod = extractModule(parsed);

    expect(mod.imports).toEqual(['react']);
    expect(mod.functions).toHaveLength(1);
    expect(mod.functions[0].name).toBe('Header');
  });
});

describe('formatSkeleton', () => {
  it('собирает детерминированный текстовый скелет', async () => { // 1. Добавили async
    const source1 = `
      import { a } from 'mod-a';
      export function zeta() {}
      export function alpha() {}
    `;
    const source2 = `
      import { a } from 'mod-a';
      export function alpha() {}
      export function zeta() {}
    `;

    // 2. Добавили await перед parseSource
    const parsed1 = await parseSource('one.ts', source1);
    const parsed2 = await parseSource('one.ts', source2);

    // 3. Передаем уже готовые объекты в extractModule
    const mod1 = extractModule(parsed1);
    const mod2 = extractModule(parsed2);

    const skeleton1: Skeleton = {
      modules: [mod1],
      totalFiles: 1,
      totalFunctions: mod1.functions.length,
    };
    const skeleton2: Skeleton = {
      modules: [mod2],
      totalFiles: 1,
      totalFunctions: mod2.functions.length,
    };

    const text1 = formatSkeleton(skeleton1);
    const text2 = formatSkeleton(skeleton2);

    expect(text1).toBe(text2);
    expect(text1).toContain('alpha');
    expect(text1).toContain('zeta');
    expect(text1.indexOf('alpha')).toBeLessThan(text1.indexOf('zeta'));
  });
});

describe('параметры, тип возврата и честный список экспортов', () => {
  it('сохраняет параметры и тип возврата функции', async () => {
    const source = `
      export function add(a: number, b: number): number {
        return a + b;
      }

      export const greet = (name: string): string => 'hi ' + name;
    `;

    const mod = extractModule(await parseSource('math.ts', source));
    const add = mod.functions.find((f) => f.name === 'add');
    const greet = mod.functions.find((f) => f.name === 'greet');

    expect(add).toMatchObject({ params: ['a: number', 'b: number'], returns: 'number', isAsync: false });
    expect(greet).toMatchObject({ params: ['name: string'], returns: 'string' });
  });

  it('показывает методы класса с именем владельца и их параметры', async () => {
    const source = `
      export class UserService {
        async getUser(id: string): Promise<User> {
          return fetchUser(id);
        }
      }
    `;

    const mod = extractModule(await parseSource('service.ts', source));
    const method = mod.functions.find((f) => f.name === 'UserService.getUser');

    expect(method).toMatchObject({
      params: ['id: string'],
      returns: 'Promise<User>',
      isAsync: true,
    });
  });

  it('не выдаёт неэкспортированные функции за публичный API', async () => {
    const source = `
      function helper(x: number) { return x * 2; }
      export function main() { return helper(1); }
      export { helper as util };
    `;

    const mod = extractModule(await parseSource('main.ts', source));

    expect(mod.functions.map((f) => f.name).sort()).toEqual(['helper', 'main']);
    expect(mod.exports.sort()).toEqual(['main', 'util']);
  });

  it('разбирает параметры и возврат Python-функции', async () => {
    const source = `
def total(items: list[int], tax: float = 0.2) -> float:
    return sum(items) * (1 + tax)
    `;

    const mod = extractModule(await parseSource('billing.py', source));
    const fn = mod.functions.find((f) => f.name === 'total');

    expect(fn?.params).toEqual(['items: list[int]', 'tax: float = 0.2']);
    expect(fn?.returns).toBe('float');
  });

  it('видит Python-импорты, классы, методы и публичные имена верхнего уровня', async () => {
    const source = `
import os
from pathlib import Path

class Cart:
    def total(self, items: list[int]) -> int:
        return sum(items)

def checkout(cart: Cart) -> None:
    print(cart)
`;

    const mod = extractModule(await parseSource('shop.py', source));

    expect(mod.imports).toEqual(['os', 'pathlib']);
    expect(mod.classes).toEqual(['Cart']);
    expect(mod.exports).toEqual(['Cart', 'checkout']);
    expect(mod.functions.map((f) => f.name)).toEqual(['Cart.total', 'checkout']);
  });
});
