import type { Node } from 'web-tree-sitter';

import { parseSource } from '@/lib/core/parser/parser';
import type { ParsedSource } from '@/lib/core/types';

/**
 * Индекс символов проекта поверх tree-sitter.
 *
 * `search_code` ищет строки: чтобы найти `calculateTotal`, модель всё равно
 * читает файлы наугад. Индекс отвечает сразу адресом символа (файл + строка),
 * причём разбор кэшируется по содержимому файла: правка одного файла не
 * заставляет перепарсивать весь проект.
 *
 * Живёт в памяти вкладки рядом с VFS. Модуль не тянет React и серверные
 * зависимости; в Node (vitest, скрипты) грамматики читаются с диска.
 */

export type SymbolKind =
  | 'function'
  | 'class'
  | 'method'
  | 'interface'
  | 'type'
  | 'enum'
  | 'variable';

export interface CodeSymbol {
  name: string;
  kind: SymbolKind;
  path: string;
  /** Одна-based номер строки: так его показывает редактор. */
  line: number;
}

export interface SymbolFile {
  path: string;
  content: string;
}

export interface SymbolIndexStats {
  parsed: number;
  cached: number;
  /** Файлы, которые выпали из индекса: их больше нет в песочнице. */
  dropped: number;
  files: number;
  symbols: number;
}

export type SymbolParser = (path: string, content: string) => Promise<CodeSymbol[]>;

/** Больше в память вкладки не кладём: грамматика парсит текст, а не весь монорепо. */
export const SYMBOL_FILES_LIMIT = 400;
export const SYMBOL_RESULT_LIMIT = 20;
const SYMBOL_MAX_CHARS = 2_000;

/** Стрелочные функции: имя живёт в переменной, а не в самой функции. */
const FUNCTION_VALUE_TYPES = ['arrow_function', 'function_expression'];
const NAMED_FUNCTION_TYPES = ['function_declaration', 'generator_function_declaration', 'function_definition'];

function lineOf(node: Node): number {
  return node.startPosition.row + 1;
}

/** Чистый обход AST: имена и строки без чтения файлов и без VFS. */
export function extractSymbols(parsed: ParsedSource): CodeSymbol[] {
  const symbols: CodeSymbol[] = [];
  const seen = new Set<string>();

  const add = (name: string, kind: SymbolKind, node: Node) => {
    const clean = name.trim();
    if (clean.length === 0) return;

    // Одно имя на файл: перегрузки и повторные объявления не должны дублироваться.
    const key = `${kind}:${clean}`;
    if (seen.has(key)) return;
    seen.add(key);

    symbols.push({ name: clean, kind, path: parsed.filePath, line: lineOf(node) });
  };

  function walk(node: Node, owner: string | null) {
    switch (node.type) {
      case 'variable_declarator': {
        const name = node.childForFieldName('name');
        const value = node.childForFieldName('value');
        if (name && value && FUNCTION_VALUE_TYPES.includes(value.type)) {
          add(owner ? `${owner}.${name.text}` : name.text, 'function', name);
        }
        break;
      }

      case 'method_definition': {
        const name = node.childForFieldName('name');
        if (name) add(owner ? `${owner}.${name.text}` : name.text, 'method', name);
        break;
      }

      case 'class_declaration':
      case 'class_definition': {
        const name = node.childForFieldName('name');
        if (name) add(name.text, 'class', name);
        break;
      }

      case 'interface_declaration': {
        const name = node.childForFieldName('name');
        if (name) add(name.text, 'interface', name);
        break;
      }

      case 'type_alias_declaration': {
        const name = node.childForFieldName('name');
        if (name) add(name.text, 'type', name);
        break;
      }

      case 'enum_declaration': {
        const name = node.childForFieldName('name');
        if (name) add(name.text, 'enum', name);
        break;
      }

      default:
        if (NAMED_FUNCTION_TYPES.includes(node.type)) {
          const name = node.childForFieldName('name');
          if (name) add(name.text, 'function', name);
        }
    }

    const nextOwner =
      node.type === 'class_declaration' || node.type === 'class_definition'
        ? (node.childForFieldName('name')?.text ?? owner)
        : owner;

    for (const child of node.namedChildren) walk(child, nextOwner);
  }

  walk(parsed.tree.rootNode, null);
  return symbols;
}

/** Парсер по умолчанию: неподдерживаемый файл — не ошибка, просто ноль символов. */
export async function parseFileSymbols(path: string, content: string): Promise<CodeSymbol[]> {
  try {
    return extractSymbols(await parseSource(path, content));
  } catch {
    return [];
  }
}

export class SymbolIndex {
  private readonly files = new Map<string, { content: string; symbols: CodeSymbol[] }>();

  constructor(private readonly parse: SymbolParser = parseFileSymbols) {}

  get filesCount(): number {
    return this.files.size;
  }

  get symbolsCount(): number {
    let total = 0;
    for (const entry of this.files.values()) total += entry.symbols.length;
    return total;
  }

  /**
   * Обновляет индекс: парсит только изменённые файлы и выбрасывает исчезнувшие.
   * Сравнение по содержимому, а не по mtime: редактор переписывает файл целиком.
   */
  async update(files: readonly SymbolFile[]): Promise<SymbolIndexStats> {
    const limit = files.slice(0, SYMBOL_FILES_LIMIT);
    const seen = new Set<string>();
    let parsed = 0;
    let cached = 0;

    for (const file of limit) {
      seen.add(file.path);
      const previous = this.files.get(file.path);

      if (previous && previous.content === file.content) {
        cached += 1;
        continue;
      }

      const symbols = await this.parse(file.path, file.content);
      this.files.set(file.path, { content: file.content, symbols });
      parsed += 1;
    }

    let dropped = 0;
    for (const path of [...this.files.keys()]) {
      if (seen.has(path)) continue;
      this.files.delete(path);
      dropped += 1;
    }

    return { parsed, cached, dropped, files: this.files.size, symbols: this.symbolsCount };
  }

  /** Поиск по имени: точное совпадение, затем начало имени, затем вхождение. */
  search(query: string, limit: number = SYMBOL_RESULT_LIMIT): CodeSymbol[] {
    const needle = query.trim().toLowerCase();
    if (needle.length < 2) return [];

    const scored: Array<{ symbol: CodeSymbol; score: number }> = [];

    for (const entry of this.files.values()) {
      for (const symbol of entry.symbols) {
        const name = symbol.name.toLowerCase();
        const score = name === needle ? 0 : name.startsWith(needle) ? 1 : name.includes(needle) ? 2 : -1;
        if (score < 0) continue;
        scored.push({ symbol, score });
      }
    }

    return scored
      .sort((left, right) => left.score - right.score || left.symbol.name.localeCompare(right.symbol.name))
      .slice(0, limit)
      .map((item) => item.symbol);
  }
}

/**
 * Ответ инструменту: адрес, вид и имя. Пустой результат честно отправляет к
 * `search_code`, чтобы модель не повторяла тот же запрос.
 */
export function formatSymbolMatches(query: string, matches: readonly CodeSymbol[], indexSize = 0): string {
  if (matches.length === 0) {
    return `Символ «${query.trim()}» не найден (файлов в индексе: ${indexSize}). Попробуй search_code: возможно, это строка, а не имя.`;
  }

  const lines = matches.map((symbol) => `${symbol.path}:${symbol.line} — ${symbol.kind} ${symbol.name}`);
  const text = `Символы (${matches.length}):\n${lines.join('\n')}`;
  return text.length > SYMBOL_MAX_CHARS ? `${text.slice(0, SYMBOL_MAX_CHARS)}\n… (ответ обрезан: уточни имя)` : text;
}

/** Расширения, которые имеет смысл отдавать парсеру: остальное — не код. */
export function isIndexableFile(path: string): boolean {
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  return ['ts', 'tsx', 'mts', 'cts', 'js', 'jsx', 'mjs', 'cjs', 'py'].includes(ext);
}
