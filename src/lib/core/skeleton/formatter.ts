import type { Skeleton, SkeletonModule } from '../types';
import { CORE_CONFIG } from '../config';

/**
 * Собирает скелет проекта в компактный текст для кэш-префикса.
 * Формат детерминирован: одинаковый вход → одинаковый выход (байт-в-байт).
 */
export function formatSkeleton(skeleton: Skeleton): string {
  const modules = [...skeleton.modules].sort((a, b) =>
    a.filePath.localeCompare(b.filePath)
  );

  const lines: string[] = [];
  lines.push('=== PROJECT SKELETON ===');
  lines.push(
    `files: ${skeleton.totalFiles} | functions: ${skeleton.totalFunctions}`
  );
  lines.push('');

  for (const mod of modules) {
    lines.push(formatModule(mod));
    lines.push('');
  }

  const text = lines.join('\n');

  // Грубая оценка: 1 токен ≈ 4 символа. Если превышаем лимит — режем.
  const estimatedTokens = Math.ceil(text.length / 4);
  if (estimatedTokens <= CORE_CONFIG.SKELETON_MAX_TOKENS) {
    return text;
  }

  return truncateToLimit(modules, CORE_CONFIG.SKELETON_MAX_TOKENS);
}

function formatModule(mod: SkeletonModule): string {
  const parts: string[] = [];
  parts.push(`## ${mod.filePath} (${mod.language})`);

  if (mod.imports.length > 0) {
    parts.push(`imports: ${mod.imports.sort().join(', ')}`);
  }
  if (mod.exports.length > 0) {
    parts.push(`exports: ${mod.exports.sort().join(', ')}`);
  }
  if (mod.classes.length > 0) {
    parts.push(`classes: ${mod.classes.sort().join(', ')}`);
  }
  if (mod.interfaces.length > 0) {
    parts.push(`interfaces: ${mod.interfaces.sort().join(', ')}`);
  }
  if (mod.functions.length > 0) {
    const fns = mod.functions
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((f) => {
        const asyncPrefix = f.isAsync ? 'async ' : '';
        return `${asyncPrefix}${f.name}(${f.params.join(', ')})`;
      });
    parts.push(`functions: ${fns.join('; ')}`);
  }

  return parts.join('\n');
}

function truncateToLimit(modules: SkeletonModule[], maxTokens: number): string {
  const maxChars = maxTokens * 4;
  const lines: string[] = ['=== PROJECT SKELETON (truncated) ==='];

  for (const mod of modules) {
    const block = formatModule(mod);
    if (lines.join('\n').length + block.length > maxChars) break;
    lines.push(block);
  }

  return lines.join('\n');
}