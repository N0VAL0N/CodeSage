import { ESLint } from 'eslint';
import globals from 'globals';

export interface ValidationResult {
  valid: boolean;
  errors: Array<{ line: number; column: number; message: string; ruleId: string | null }>;
}

export async function validateCode(
  code: string,
  filePath: string
): Promise<ValidationResult> {
  const eslint = new ESLint({
    overrideConfigFile: true,
    overrideConfig: {
      languageOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
        parserOptions: {
          ecmaFeatures: { jsx: true },
        },
        // Вот она, магия: подтягиваем готовые глобалы
        globals: {
          ...globals.browser,
          ...globals.node,
        },
      },
      rules: {
        'no-undef': 'error',
        'no-unused-vars': 'warn',
        'no-unreachable': 'error',
        'no-dupe-keys': 'error',
        'no-const-assign': 'error',
        'no-func-assign': 'error',
        'no-obj-calls': 'error',
        'no-redeclare': 'error',
      },
    },
  });

  try {
    const results = await eslint.lintText(code, { filePath });
    const messages = results[0]?.messages || [];

    const errors = messages
      .filter((m) => m.severity === 2)
      .map((m) => ({
        line: m.line || 0,
        column: m.column || 0,
        message: m.message,
        ruleId: m.ruleId,
      }));

    return {
      valid: errors.length === 0,
      errors,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Не удалось разобрать файл';
    return {
      valid: false,
      errors: [{ line: 0, column: 0, message, ruleId: 'parse-error' }],
    };
  }
}