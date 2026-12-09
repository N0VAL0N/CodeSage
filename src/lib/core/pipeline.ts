import type {
  ProcessProjectInput,
  ProcessProjectOutput,
  MaskResult,
  InjectionResult,
  Skeleton,
  SkeletonModule,
  ParsedSource
} from './types';
import { parseSource } from './parser/parser';
import { extractModule } from './skeleton/extractor';
import { formatSkeleton } from './skeleton/formatter';
import { maskSource } from './masker/masker';
import { detectInjection } from './injection/detector';
import { buildContext } from './context/builder';
import { isIgnoredPath } from './paths';

export interface PipelineResult extends ProcessProjectOutput {
  skeletonText: string;
  blocked: boolean;
  blockReason?: string;
  /** Файл, из-за которого проект заблокирован (для диагностики в UI). */
  blockedPath?: string;
}

export function processProject(input: ProcessProjectInput): PipelineResult {
  const modules: SkeletonModule[] = [];
  const masks: MaskResult[] = [];
  const injections: InjectionResult = { safe: true, findings: [] };
  
  // 1. Определяем главный язык
  const langCounts: Record<string, number> = {};
  for (const file of input.files) {
    if (file.path.endsWith('.tsx')) langCounts['tsx'] = (langCounts['tsx'] || 0) + 1;
    else if (file.path.endsWith('.ts')) langCounts['typescript'] = (langCounts['typescript'] || 0) + 1;
    else if (file.path.endsWith('.js') || file.path.endsWith('.jsx')) langCounts['javascript'] = (langCounts['javascript'] || 0) + 1;
  }
  
  // TODO: Здесь будет вызов AdapterRegistry для мультиязычности.
  // Сейчас fallback на typescript.
  const projectLang = (Object.keys(langCounts).sort((a, b) => langCounts[b] - langCounts[a])[0] || 'typescript') as 'javascript' | 'typescript' | 'tsx';

  for (const file of input.files) {
    // Тесты, фикстуры, декларации и сборки в скелет не нужны, а их литералы
    // (тестовые примеры инъекций) ложно блокировали бы весь проект.
    if (isIgnoredPath(file.path)) {
      continue;
    }

    let parsed: ParsedSource;
    try {
      // Пока используем парсер JS/TS. Для других языков здесь будет выбор адаптера.
      parsed = parseSource(file.path, file.content);
    } catch {
      continue; // Игнорируем неподдерживаемые расширения (например, .py)
    }

    const injResult = detectInjection(parsed, projectLang);
    if (!injResult.safe) {
      return {
        skeleton: { modules: [], totalFiles: 0, totalFunctions: 0 },
        masks: [],
        injections: injResult,
        payload: null,
        skeletonText: '',
        blocked: true,
        blockReason: injResult.findings[0].reason,
        blockedPath: parsed.filePath,
      };
    }
    injections.findings.push(...injResult.findings);

    const mod = extractModule(parsed);
    modules.push(mod);

    const maskResult = maskSource(parsed);
    masks.push(maskResult);
  }

  const skeleton: Skeleton = {
    modules,
    totalFiles: modules.length,
    totalFunctions: modules.reduce((acc, m) => acc + m.functions.length, 0),
  };

  const skeletonText = formatSkeleton(skeleton);

  const payload = buildContext({
    skeleton,
    skeletonText,
    policyMd: input.policyMd,
    currentStep: null,
  });

  return { skeleton, masks, injections, payload, skeletonText, blocked: false };
}