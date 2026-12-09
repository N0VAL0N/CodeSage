import { describe, it, expect } from 'vitest';
import { parseSource } from '../../parser/parser';
import { extractModule } from '../extractor';
import { formatSkeleton } from '../formatter';
import type { Skeleton } from '../../types';

describe('extractModule', () => {
  it('извлекает импорты, экспорты и функции из TS', () => {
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

    const parsed = parseSource('utils.ts', source);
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

  it('извлекает классы и интерфейсы', () => {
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

    const parsed = parseSource('service.ts', source);
    const mod = extractModule(parsed);

    expect(mod.interfaces).toEqual(['User', 'Role']);
    expect(mod.classes).toEqual(['UserService']);
  });

  it('извлекает функции из React-компонента с TSX', () => {
    const source = `
      import React from 'react';

      export function Header({ title }: { title: string }) {
        return <h1>{title}</h1>;
      }
    `;

    const parsed = parseSource('Header.tsx', source);
    const mod = extractModule(parsed);

    expect(mod.imports).toEqual(['react']);
    expect(mod.functions).toHaveLength(1);
    expect(mod.functions[0].name).toBe('Header');
  });
});

describe('formatSkeleton', () => {
  it('собирает детерминированный текстовый скелет', () => {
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

    const mod1 = extractModule(parseSource('one.ts', source1));
    const mod2 = extractModule(parseSource('one.ts', source2));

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