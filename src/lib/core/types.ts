// ============ Parser ============
export type SupportedLanguage = 'javascript' | 'typescript' | 'tsx';

export interface ParsedSource {
  filePath: string;
  language: SupportedLanguage;
  source: string;
  program: unknown;
  comments?: Array<{ value: string; start: number; end: number }>; // ← добавить
}

// ============ Skeleton ============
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

// ============ Masker ============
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

// ============ Injection ============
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

// ============ Context ============
export interface ContextPayload {
  cachePrefix: string;
  dynamicPart: string;
  estimatedTokens: number;
}

// ============ Plan ============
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

// ============ Pipeline ============
export interface ProcessProjectInput {
  files: Array<{ path: string; content: string }>;
  policyMd?: string;
}

export interface ProcessProjectOutput {
  skeleton: Skeleton;
  masks: MaskResult[];
  injections: InjectionResult;
  payload: ContextPayload | null;
}

// ============ Adapters (Мультиязычность) ============
export interface ILanguageAdapter {
  /** Расширения, которые поддерживает этот адаптер */
  extensions: string[];
  
  /** Парсит исходник */
  parse(filePath: string, source: string): unknown; 
  
  /** Извлекает скелет из распарсенного AST */
  extract(parsed: { filePath: string, source: string, program: unknown }): SkeletonModule;
  
  /** Возвращает список комментариев из AST (для детектора инъекций) */
  getComments(program: unknown): Array<{ value: string }>;
  
  /** Возвращает список строковых литералов из AST (для маскера и детектора) */
  getStringLiterals(program: unknown): Array<{ value: string, start: number, end: number }>;
}