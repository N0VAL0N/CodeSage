import type { Tree } from 'web-tree-sitter';

export type SupportedLanguage = 
  | 'javascript' | 'typescript' | 'tsx' | 'python' | 'rust' | 'go' | 'c' | 'cpp';

export interface ParsedSource {
  filePath: string;
  language: SupportedLanguage;
  source: string;
  tree: Tree;
}

export interface SkeletonFunction {
  name: string;
  params: string[];
  returns: string | null;
  isAsync: boolean;
}

export interface SkeletonModule {
  filePath: string;
  language: SupportedLanguage;
  imports: string[];
  exports: string[];
  functions: SkeletonFunction[];
  classes: string[];
  interfaces: string[];
}

export interface Skeleton {
  modules: SkeletonModule[];
  totalFiles: number;
  totalFunctions: number;
}

export type MaskCategory = 'env' | 'api_key' | 'pii' | 'db_connection' | 'secret';

export interface MaskedItem {
  category: MaskCategory;
  originalHash: string;
  placeholder: string;
  location: string;
}

export interface MaskResult {
  maskedSource: string;
  items: MaskedItem[];
  blocked: MaskedItem[];
}

export interface InjectionFinding {
  reason: 'pattern' | 'language_mismatch' | 'script_like';
  location: string;
  snippet: string;
  severity: 'block' | 'warn';
}

export interface InjectionResult {
  safe: boolean;
  findings: InjectionFinding[];
}

export interface ContextPayload {
  cachePrefix: string;
  dynamicPart: string;
  estimatedTokens: number;
}

export type StepStatus = 'pending' | 'active' | 'done' | 'failed';

export interface PlanStep {
  id: string;
  seq: number;
  title: string;
  instruction: string;
  type: 'read' | 'debug' | 'refactor';
  status: StepStatus;
  result: string | null;
  tokensUsed: number;
}

// ВОЗВРАЩАЕМ ЭТОТ ИНТЕРФЕЙС:
export interface ProcessProjectOutput {
  skeleton: Skeleton;
  masks: MaskResult[];
  injections: InjectionResult;
  payload: ContextPayload | null;
}

export interface ProcessProjectInput {
  files: Array<{ path: string; content: string }>;
  policyMd?: string;
}

export interface CodePatch {
  search: string;
  replace: string;
  explanation: string;
  /** Файл, к которому относится патч (Cline-формат: путь перед блоком). */
  filePath?: string;
}

export interface ParsedAIResponse {
  text: string;
  patches: CodePatch[];
}