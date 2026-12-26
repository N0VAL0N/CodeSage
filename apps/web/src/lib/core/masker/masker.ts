import type { MaskCategory, MaskResult, MaskedItem, ParsedSource } from '../types';
import { CORE_CONFIG } from '../config';
import { shannonEntropy } from './entropy';
import { matchSecretName, matchPii } from './patterns';
import { sha256Hex } from './hash';
import type { Node } from 'web-tree-sitter';

interface MaskCandidate {
  category: MaskCategory;
  value: string;
  start: number;
  end: number;
}

export function maskSource(parsed: ParsedSource): MaskResult {
  const candidates: MaskCandidate[] = [];

  function walk(node: Node) {
    // Находим все строки (включая шаблонные)
    if (['string', 'template_string'].includes(node.type)) {
      const value = node.text.slice(1, -1); // Убираем кавычки
      if (!value) return;

      let category: MaskCategory | null = null;

      // Проверяем имя переменной или свойства перед строкой
      const parent = node.parent;
      if (parent?.type === 'variable_declarator') {
        const nameNode = parent.childForFieldName('name');
        if (nameNode) category = matchSecretName(nameNode.text);
      } else if (parent?.type === 'pair') {
        const keyNode = parent.childForFieldName('key');
        if (keyNode) category = matchSecretName(keyNode.text);
      } else if (parent?.type === 'assignment_expression') {
        const leftNode = parent.childForFieldName('left');
        if (leftNode) category = matchSecretName(leftNode.text);
      }

      // Если по имени не нашли, проверяем на PII или энтропию
      if (!category) {
        category = matchPii(value);
        if (!category && value.length >= CORE_CONFIG.MIN_SECRET_LENGTH) {
          const entropy = shannonEntropy(value);
          const isHexKey = /^[a-f0-9]{32,}$/i.test(value) && entropy > 3.5;
          if (entropy >= CORE_CONFIG.ENTROPY_THRESHOLD || isHexKey) {
            category = 'secret';
          }
        }
      }

      if (category) {
        candidates.push({
          category,
          value,
          start: node.startIndex + 1, // +1 чтобы оставить кавычку
          end: node.endIndex - 1,
        });
      }
    }

    for (const child of node.namedChildren) {
      walk(child);
    }
  }

  walk(parsed.tree.rootNode);

  // Сортировка и замена
  candidates.sort((a, b) => a.start - b.start);
  const items: MaskedItem[] = [];
  const blocked: MaskedItem[] = [];
  let maskedSource = parsed.source;
  let offset = 0;

  for (const cand of candidates) {
    const placeholder = `__MASKED_${cand.category.toUpperCase()}__`;
    const hash = sha256Hex(cand.value);

    const item: MaskedItem = {
      category: cand.category,
      originalHash: hash,
      placeholder,
      location: `${parsed.filePath}:${cand.start}-${cand.end}`,
    };

    if (cand.category !== 'pii') blocked.push(item);
    items.push(item);

    const raw = parsed.source.slice(cand.start - 1 + offset, cand.end + 1 + offset);
    const quote = raw[0];
    const replacement = `${quote}${placeholder}${quote}`;
    maskedSource = maskedSource.slice(0, cand.start - 1 + offset) + replacement + maskedSource.slice(cand.end + 1 + offset);
    offset += replacement.length - (cand.end - cand.start + 2);
  }

  return { maskedSource, items, blocked };
}