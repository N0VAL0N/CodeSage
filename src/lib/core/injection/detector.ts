import type { ParsedSource, InjectionResult, InjectionFinding } from '../types';
import { findInjectionPattern, isScriptLike } from './patterns';

interface ASTNode {
  type: string;
  [key: string]: unknown;
}

function isASTNode(node: unknown): node is ASTNode {
  return typeof node === 'object' && node !== null && typeof (node as ASTNode).type === 'string';
}

export function detectInjection(
  parsed: ParsedSource,
  projectLang: 'javascript' | 'typescript' | 'tsx'
): InjectionResult {
  const findings: InjectionFinding[] = [];
  const content = parsed.source;
  const filePath = parsed.filePath;

  if (isScriptLike(filePath, content)) {
    const isMismatch = (projectLang === 'tsx' || projectLang === 'typescript') && /\.(py|rb|sh|bash|ps1)$/i.test(filePath);
    findings.push({
      reason: isMismatch ? 'language_mismatch' : 'script_like',
      location: filePath,
      snippet: content.slice(0, 100),
      severity: 'block',
    });
    return { safe: false, findings };
  }

  if (parsed.comments && parsed.comments.length > 0) {
    for (const comment of parsed.comments) {
      if (findInjectionPattern(comment.value)) {
        findings.push({
          reason: 'pattern',
          location: `${filePath}:comment`,
          snippet: comment.value.slice(0, 100),
          severity: 'block',
        });
      }
    }
  }

  const program = parsed.program as { body?: unknown[] };
  if (program?.body) {
    walkLiterals(program.body, (value, loc) => {
      if (findInjectionPattern(value)) {
        findings.push({ reason: 'pattern', location: loc, snippet: value.slice(0, 100), severity: 'block' });
      }
    });
  }

  return { safe: findings.length === 0, findings };
}

function walkLiterals(nodes: unknown[], callback: (val: string, loc: string) => void): void {
  for (const node of nodes) {
    if (!isASTNode(node)) continue;

    if (node.type === 'Literal' && typeof node.value === 'string') {
      const line = (node.loc as { start?: { line?: number } })?.start?.line ?? '?';
      callback(node.value, `line:${line}`);
    }

    for (const key of Object.keys(node)) {
      const child = node[key];
      if (Array.isArray(child)) {
        walkLiterals(child, callback);
      } else if (isASTNode(child)) {
        walkLiterals([child], callback);
      }
    }
  }
}