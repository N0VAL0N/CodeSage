import { parseSync } from 'oxc-parser';
import type { ILanguageAdapter, ParsedSource } from '../../types';
import { extractModule } from '../../skeleton/extractor';

// Строгие типы для AST (вместо any)
interface ASTNode {
  type: string;
  start?: number;
  end?: number;
  value?: string;
  name?: string;
  [key: string]: unknown;
}

function isASTNode(node: unknown): node is ASTNode {
  return typeof node === 'object' && node !== null && typeof (node as ASTNode).type === 'string';
}

export const typescriptAdapter: ILanguageAdapter = {
  extensions: ['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs'],

  parse(filePath: string, source: string) {
    const result = parseSync(filePath, source);
    return result;
  },

  extract(parsed) {
    // Переиспользуем наш extractor.ts (он ждет ParsedSource)
    return extractModule(parsed as unknown as ParsedSource);
  },

  getComments(program: unknown) {
    const p = program as { comments?: Array<{ value: string }> };
    return p?.comments || [];
  },

  getStringLiterals(program: unknown) {
    const literals: Array<{ value: string, start: number, end: number }> = [];
    
    function walk(node: unknown) {
      if (Array.isArray(node)) {
        node.forEach(walk);
        return;
      }
      if (!isASTNode(node)) return;

      if (node.type === 'Literal' && typeof node.value === 'string' && typeof node.start === 'number' && typeof node.end === 'number') {
        literals.push({ value: node.value, start: node.start, end: node.end });
      }

      for (const key of Object.keys(node)) {
        walk(node[key]);
      }
    }

    walk(program);
    return literals;
  }
};