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
import { isAnalysisExcludedPath } from './paths';

/** Файл, который не попал в скелет из-за ошибки парсера (а не политики отбора). */
export interface ParsedFileFailure {
  path: string;
  reason: string;
}

export interface PipelineResult extends ProcessProjectOutput {
  skeletonText: string;
  blocked: boolean;
  blockReason?: string;
  blockedPath?: string;
  /** Не разобрали — отдаём наверх, чтобы не превращаться в «пустой скелет, но 200 OK». */
  failed: ParsedFileFailure[];
  /** Отфильтровано политикой: тесты, сборки, .d.ts, минифицированные бандлы. */
  skipped: number;
}

function toMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function processProject(input: ProcessProjectInput): Promise<PipelineResult> {
  const modules: SkeletonModule[] = [];
  const masks: MaskResult[] = [];
  const injections: InjectionResult = { safe: true, findings: [] };
  const failed: ParsedFileFailure[] = [];
  let skipped = 0;

  for (const file of input.files) {
    // Тесты/сборки в скелет не нужны, а строковые примеры инъекций в тестах
    // детектор принимает за атаку и блокирует весь проект.
    if (isAnalysisExcludedPath(file.path)) {
      skipped += 1;
      continue;
    }

    let parsed: ParsedSource;
    try {
      parsed = await parseSource(file.path, file.content);
    } catch (error) {
      // Неподдерживаемое расширение — это норма (скрипты, конфиги, ассеты).
      // Ошибку парсера для поддерживаемого файла показываем как failure.
      if (toMessage(error).startsWith('Unsupported file extension')) {
        skipped += 1;
      } else {
        failed.push({ path: file.path, reason: toMessage(error) });
      }
      continue;
    }

    const injResult = detectInjection(parsed);
    if (!injResult.safe) {
      return {
        skeleton: { modules: [], totalFiles: 0, totalFunctions: 0 },
        masks: [],
        injections: injResult,
        payload: null,
        skeletonText: '',
        blocked: true,
        blockReason: injResult.findings[0].reason,
        blockedPath: file.path,
        failed,
        skipped,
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

  return { skeleton, masks, injections, payload, skeletonText, blocked: false, failed, skipped };
}
