import type { ParsedSource, SkeletonFunction, SkeletonModule, SupportedLanguage } from '../types';
import type { Node } from 'web-tree-sitter';

/** Списки параметров: TS/JS — formal_parameters, Python — parameters. */
const PARAM_LIST_TYPES = ['formal_parameters', 'parameters'];

/** Объявления функций, которые называем по полю name. */
const NAMED_FUNCTION_TYPES = [
  'function_declaration',
  'generator_function_declaration',
  'function_definition', // python
];

/** Функции-значения: их имя живёт в variable_declarator, а не в самой функции. */
const FUNCTION_VALUE_TYPES = ['arrow_function', 'function_expression'];

const MAX_PARAM_LENGTH = 60;

function toSingleLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function findChild(node: Node, types: readonly string[]): Node | null {
  return node.namedChildren.find((child) => types.includes(child.type)) ?? null;
}

/** ': number' / '-> int' → 'number' / 'int'. */
function cleanTypeAnnotation(text: string): string {
  return text.replace(/^\s*(?::|->)/, '').trim();
}

/**
 * Что реально отдано наружу: имена из `export ...` в порядке объявления.
 * Раньше в exports попадало вообще всё, из-за чего скелет врал про публичный API файла.
 *
 * В Python нет экспортов: публичный API — все объявления верхнего уровня.
 */
function collectExports(root: Node, language: SupportedLanguage): { names: string[]; hasDefault: boolean } {
  const names: string[] = [];
  let hasDefault = false;

  const add = (name: string) => {
    if (name && !names.includes(name)) names.push(name);
  };

  if (language === 'python') {
    for (const node of root.namedChildren) {
      const declaration = node.type === 'decorated_definition' ? node.namedChildren.at(-1) : node;
      if (!declaration) continue;
      if (declaration.type !== 'function_definition' && declaration.type !== 'class_definition') continue;
      const name = declaration.childForFieldName('name');
      if (name) add(name.text);
    }
    return { names, hasDefault };
  }

  for (const node of root.namedChildren) {
    if (node.type !== 'export_statement') continue;
    if (/^export\s+default\b/.test(node.text)) hasDefault = true;

    const declaration = node.childForFieldName('declaration');
    if (declaration) {
      const name = declaration.childForFieldName('name');
      if (name) add(name.text);

      // export const a = 1, b = 2;
      for (const declarator of declaration.namedChildren) {
        if (declarator.type !== 'variable_declarator') continue;
        const declared = declarator.childForFieldName('name');
        if (declared) add(declared.text);
      }
    }

    // export { add, subtract as sub };
    const clause = findChild(node, ['export_clause']);
    if (clause) {
      for (const specifier of clause.namedChildren) {
        if (specifier.type !== 'export_specifier') continue;
        const exported = specifier.childForFieldName('alias') ?? specifier.childForFieldName('name');
        if (exported) add(exported.text);
      }
    }
  }

  return { names, hasDefault };
}

/** Параметры в том виде, как их видит читатель: 'a: number', '{ title }: Props'. */
function extractParams(fn: Node): string[] {
  const list = fn.childForFieldName('parameters') ?? findChild(fn, PARAM_LIST_TYPES);
  if (!list) return [];

  return list.namedChildren
    .map((param) => toSingleLine(param.text))
    .filter((text) => text.length > 0)
    .map((text) => (text.length > MAX_PARAM_LENGTH ? `${text.slice(0, MAX_PARAM_LENGTH)}…` : text));
}

/** Тип возврата: поле return_type или аннотация переменной для стрелочных функций. */
function extractReturnType(fn: Node, declarator: Node | null): string | null {
  const own = fn.childForFieldName('return_type');
  if (own) return cleanTypeAnnotation(own.text) || null;

  // const f: (n: number) => string = (n) => String(n);
  const annotation = declarator ? findChild(declarator, ['type_annotation']) : null;
  if (!annotation) return null;

  const text = cleanTypeAnnotation(annotation.text);
  const arrow = text.lastIndexOf('=>');
  const returns = arrow === -1 ? text : text.slice(arrow + 2);
  return toSingleLine(returns) || null;
}

function extractAsync(fn: Node): boolean {
  if (fn.children.some((child) => child.type === 'async')) return true;
  return /^\s*async\b/.test(fn.text);
}

export function extractModule(parsed: ParsedSource): SkeletonModule {
  const imports: string[] = [];
  const functions: SkeletonFunction[] = [];
  const classes: string[] = [];
  const interfaces: string[] = [];

  // Список экспортов — факт из исходника, а не «все функции файла».
  const exported = collectExports(parsed.tree.rootNode, parsed.language);
  const exports: string[] = exported.hasDefault ? ['default', ...exported.names] : [...exported.names];

  const addFunction = (name: string, fn: Node, declarator: Node | null) => {
    if (!name || functions.some((existing) => existing.name === name)) return;

    functions.push({
      name,
      params: extractParams(fn),
      returns: extractReturnType(fn, declarator),
      isAsync: extractAsync(fn),
    });
  };

  function walk(node: Node, owner: string | null) {
    switch (node.type) {
      case 'import_statement': {
        const source = node.childForFieldName('source');
        if (source) {
          imports.push(source.text.replace(/['"]/g, ''));
          break;
        }

        // Python `import os, sys`: поля source нет, модули лежат в детях.
        for (const child of node.namedChildren) {
          if (child.type === 'dotted_name' || child.type === 'aliased_import') {
            imports.push(child.text.split(/\s+as\s+/)[0]);
          }
        }
        break;
      }

      // Python: from pathlib import Path. Поля source у узла нет, поэтому модуль
      // достаём из текста, отбрасывая импортируемые имена.
      case 'import_from_statement':
      case 'future_import_statement': {
        const match = /^\s*from\s+([\w.]+)\s+import\b/.exec(node.text);
        if (match) imports.push(match[1]);
        break;
      }

      case 'python_import_statement': {
        // Так tree-sitter-python называет `import a, b`; если грамматика версии
        // использует import_statement, ветка выше уже отработала.
        for (const child of node.namedChildren) {
          if (child.type === 'dotted_name' || child.type === 'aliased_import') {
            imports.push(child.text.split(/\s+as\s+/)[0]);
          }
        }
        break;
      }

      case 'variable_declarator': {
        // const fetchData = async (url) => ... — имя берём у переменной.
        const name = node.childForFieldName('name');
        const value = node.childForFieldName('value');
        if (name && value && FUNCTION_VALUE_TYPES.includes(value.type)) {
          addFunction(name.text, value, node);
        }
        break;
      }

      case 'method_definition': {
        const name = node.childForFieldName('name');
        if (name) addFunction(owner ? `${owner}.${name.text}` : name.text, node, null);
        break;
      }

      case 'class_declaration':
      case 'class_definition': {
        const name = node.childForFieldName('name');
        if (name) classes.push(name.text);
        break;
      }

      case 'interface_declaration':
      case 'type_alias_declaration': {
        const name = node.childForFieldName('name');
        if (name) interfaces.push(name.text);
        break;
      }

      default:
        if (NAMED_FUNCTION_TYPES.includes(node.type)) {
          const name = node.childForFieldName('name');
          // Python-методы — это function_definition внутри класса: без префикса
          // foo() и Bar.foo() сливались бы в одну запись индекса.
          if (name) {
            const scoped = owner && node.type === 'function_definition'
              ? `${owner}.${name.text}`
              : name.text;
            addFunction(scoped, node, null);
          }
        }
    }

    const nextOwner =
      node.type === 'class_declaration' || node.type === 'class_definition'
        ? (node.childForFieldName('name')?.text ?? owner)
        : owner;

    for (const child of node.namedChildren) {
      walk(child, nextOwner);
    }
  }

  walk(parsed.tree.rootNode, null);

  return {
    filePath: parsed.filePath,
    language: parsed.language,
    imports,
    exports,
    functions,
    classes,
    interfaces,
  };
}
