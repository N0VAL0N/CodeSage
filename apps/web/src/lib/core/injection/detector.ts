import type { ParsedSource, InjectionResult, InjectionFinding } from '../types';
import { findInjectionPattern, isScriptLike } from './patterns';
import type { Node } from 'web-tree-sitter';

export function detectInjection(parsed: ParsedSource): InjectionResult {
  const findings: InjectionFinding[] = [];
  const content = parsed.source;
  const filePath = parsed.filePath;

  // 1. Проверка на скрипты (шебанг)
  if (isScriptLike(filePath, content)) {
    findings.push({
      reason: 'script_like',
      location: filePath,
      snippet: content.slice(0, 100),
      severity: 'block',
    });
    return { safe: false, findings };
  }

  // 2. Обход дерева
  function walk(node: Node) {
    if (node.type === 'comment') {
      if (findInjectionPattern(node.text)) {
        findings.push({
          reason: 'pattern',
          location: `${filePath}:comment`,
          snippet: node.text.slice(0, 100),
          severity: 'block',
        });
      }
    }

    if (['string', 'template_string'].includes(node.type)) {
      if (findInjectionPattern(node.text)) {
        findings.push({
          reason: 'pattern',
          location: `line:${node.startPosition.row + 1}`,
          snippet: node.text.slice(0, 100),
          severity: 'block',
        });
      }
    }

    for (const child of node.namedChildren) {
      walk(child);
    }
  }

  walk(parsed.tree.rootNode);

  return { safe: findings.length === 0, findings };
}