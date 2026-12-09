import type { ParsedSource, SkeletonModule, SkeletonFunction } from '../types';

interface ASTNode {
  type: string;
  [key: string]: unknown;
}

function isASTNode(node: unknown): node is ASTNode {
  return typeof node === 'object' && node !== null && typeof (node as ASTNode).type === 'string';
}

export function extractModule(parsed: ParsedSource): SkeletonModule {
  const imports: string[] = [];
  const exports: string[] = [];
  const functions: SkeletonFunction[] = [];
  const classes: string[] = [];
  const interfaces: string[] = [];

  const program = parsed.program as { body?: unknown[] };
  if (!program || !Array.isArray(program.body)) {
    return { filePath: parsed.filePath, language: parsed.language, imports: [], exports: [], functions: [], classes: [], interfaces: [] };
  }

  for (const node of program.body) {
    walkNode(node, { imports, exports, functions, classes, interfaces });
  }

  return { filePath: parsed.filePath, language: parsed.language, imports, exports, functions, classes, interfaces };
}

interface Collector {
  imports: string[];
  exports: string[];
  functions: SkeletonFunction[];
  classes: string[];
  interfaces: string[];
}

function walkNode(node: unknown, acc: Collector): void {
  if (!isASTNode(node)) return;

  switch (node.type) {
    case 'ImportDeclaration':
      if (isASTNode(node.source) && typeof node.source.value === 'string') acc.imports.push(node.source.value);
      break;

    case 'ExportNamedDeclaration':
      if (isASTNode(node.declaration)) {
        const decl = node.declaration;
        if (decl.type === 'FunctionDeclaration' && isASTNode(decl.id) && typeof decl.id.name === 'string') {
          acc.exports.push(decl.id.name);
        } else if (decl.type === 'ClassDeclaration' && isASTNode(decl.id) && typeof decl.id.name === 'string') {
          acc.exports.push(decl.id.name);
        } else if (decl.type === 'VariableDeclaration' && Array.isArray(decl.declarations)) {
          for (const d of decl.declarations) {
            if (isASTNode(d) && isASTNode(d.id) && typeof d.id.name === 'string') acc.exports.push(d.id.name);
          }
        } else if ((decl.type === 'TSInterfaceDeclaration' || decl.type === 'TSTypeAliasDeclaration') && isASTNode(decl.id) && typeof decl.id.name === 'string') {
          acc.exports.push(decl.id.name);
        }
        walkNode(decl, acc);
      }
      if (Array.isArray(node.specifiers)) {
        for (const spec of node.specifiers) {
          if (isASTNode(spec) && isASTNode(spec.exported) && typeof spec.exported.name === 'string') {
            acc.exports.push(spec.exported.name);
          }
        }
      }
      break;

    case 'ExportDefaultDeclaration':
      acc.exports.push('default');
      if (node.declaration) walkNode(node.declaration, acc);
      break;

    case 'ExportAllDeclaration':
      acc.exports.push('*');
      break;

    case 'FunctionDeclaration':
      acc.functions.push(extractFunction(node));
      break;

    case 'VariableDeclaration':
      if (Array.isArray(node.declarations)) {
        for (const decl of node.declarations) {
          if (isASTNode(decl) && isASTNode(decl.init) && isASTNode(decl.id) && typeof decl.id.name === 'string') {
            if (decl.init.type === 'ArrowFunctionExpression' || decl.init.type === 'FunctionExpression') {
              acc.functions.push({
                name: decl.id.name,
                params: Array.isArray(decl.init.params) ? decl.init.params.map(paramName) : [],
                returns: null,
                isAsync: !!decl.init.async,
              });
            }
          }
        }
      }
      break;

    case 'ClassDeclaration':
      if (isASTNode(node.id) && typeof node.id.name === 'string') acc.classes.push(node.id.name);
      break;

    case 'TSInterfaceDeclaration':
    case 'TSTypeAliasDeclaration':
      if (isASTNode(node.id) && typeof node.id.name === 'string') acc.interfaces.push(node.id.name);
      break;
  }
}

function extractFunction(node: ASTNode): SkeletonFunction {
  return {
    name: isASTNode(node.id) && typeof node.id.name === 'string' ? node.id.name : 'anonymous',
    params: Array.isArray(node.params) ? node.params.map(paramName) : [],
    returns: node.returnType ? 'typed' : null,
    isAsync: !!node.async,
  };
}

function paramName(param: unknown): string {
  if (!isASTNode(param)) return '?';
  if (param.type === 'Identifier' && typeof param.name === 'string') return param.name;
  if (param.type === 'AssignmentPattern' && isASTNode(param.left) && typeof param.left.name === 'string') return param.left.name;
  if (param.type === 'RestElement' && isASTNode(param.argument) && typeof param.argument.name === 'string') return `...${param.argument.name}`;
  if (param.type === 'ObjectPattern') return '{...}';
  if (param.type === 'ArrayPattern') return '[...]';
  return '?';
}