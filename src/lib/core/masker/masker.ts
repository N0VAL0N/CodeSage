import { createHash } from 'node:crypto';
import type { MaskCategory, MaskResult, MaskedItem, ParsedSource } from '../types';
import { CORE_CONFIG } from '../config';
import { shannonEntropy } from './entropy';
import { matchSecretName, matchPii } from './patterns';

interface MaskCandidate {
  category: MaskCategory;
  value: string;
  start: number;
  end: number;
}

interface ASTNode {
  type: string;
  [key: string]: unknown;
}

function isASTNode(node: unknown): node is ASTNode {
  return typeof node === 'object' && node !== null && typeof (node as ASTNode).type === 'string';
}

function isStringLiteral(node: unknown): node is { type: 'Literal', value: string, start: number, end: number } {
  return isASTNode(node) && node.type === 'Literal' && typeof node.value === 'string' && typeof node.start === 'number' && typeof node.end === 'number';
}

export function maskSource(parsed: ParsedSource): MaskResult {
  const candidates: MaskCandidate[] = [];
  const program = parsed.program as { body?: unknown[] };

  if (program?.body) {
    for (const node of program.body) {
      walk(node, candidates);
    }
  }

  candidates.sort((a, b) => a.start - b.start);

  const items: MaskedItem[] = [];
  const blocked: MaskedItem[] = [];
  let maskedSource = parsed.source;
  let offset = 0;

  for (const cand of candidates) {
    const placeholder = `__MASKED_${cand.category.toUpperCase()}__`;
    const hash = createHash('sha256').update(cand.value).digest('hex');

    const item: MaskedItem = {
      category: cand.category,
      originalHash: hash,
      placeholder,
      location: `${parsed.filePath}:${cand.start}-${cand.end}`,
    };

    if (cand.category !== 'pii') blocked.push(item);
    items.push(item);

    // Замена
    const raw = parsed.source.slice(cand.start - 1 + offset, cand.end + 1 + offset);
    const quote = raw[0];
    const replacement = `${quote}${placeholder}${quote}`;
    maskedSource = maskedSource.slice(0, cand.start - 1 + offset) + replacement + maskedSource.slice(cand.end + 1 + offset);

    offset += replacement.length - (cand.end - cand.start + 2);
  }

  return { maskedSource, items, blocked };
}

function walk(node: unknown, out: MaskCandidate[]): void {
  if (!isASTNode(node)) return;

  // Проверка Property (объекты)
  if (node.type === 'Property' && isASTNode(node.key) && node.value) {
    let keyName: string | null = null;
    if (node.key.type === 'Identifier' && typeof node.key.name === 'string') keyName = node.key.name;
    else if (node.key.type === 'Literal' && typeof node.key.value === 'string') keyName = node.key.value;

    if (keyName) {
      const category = matchSecretName(keyName);
      if (category && isStringLiteral(node.value)) {
        out.push({ category, value: node.value.value, start: node.value.start + 1, end: node.value.end - 1 });
      }
    }
  }

  // Проверка VariableDeclarator
  if (node.type === 'VariableDeclarator' && isASTNode(node.id) && typeof node.id.name === 'string' && node.init) {
    const category = matchSecretName(node.id.name);
    if (category && isStringLiteral(node.init)) {
      out.push({ category, value: node.init.value, start: node.init.start + 1, end: node.init.end - 1 });
    }
  }

  // Проверка AssignmentExpression
  if (node.type === 'AssignmentExpression' && isASTNode(node.left) && typeof node.left.name === 'string' && node.right) {
    const category = matchSecretName(node.left.name);
    if (category && isStringLiteral(node.right)) {
      out.push({ category, value: node.right.value, start: node.right.start + 1, end: node.right.end - 1 });
    }
  }

  // Энтропия и PII
  if (isStringLiteral(node)) {
    const pii = matchPii(node.value);
    if (pii) {
      out.push({ category: pii, value: node.value, start: node.start + 1, end: node.end - 1 });
      return;
    }

    if (node.value.length >= CORE_CONFIG.MIN_SECRET_LENGTH) {
      const entropy = shannonEntropy(node.value);
      const isHexKey = /^[a-f0-9]{32,}$/i.test(node.value) && entropy > 3.5;
      if (entropy >= CORE_CONFIG.ENTROPY_THRESHOLD || isHexKey) {
        out.push({ category: 'secret', value: node.value, start: node.start + 1, end: node.end - 1 });
      }
    }
  }

  // Рекурсия
  const safeNode = node as ASTNode; // <-- Приводим к базовому типу для цикла
  for (const key of Object.keys(safeNode)) {
    const child = safeNode[key];
    if (Array.isArray(child)) {
      for (const c of child) walk(c, out);
    } else if (isASTNode(child)) {
      walk(child, out);
    }
  }
}