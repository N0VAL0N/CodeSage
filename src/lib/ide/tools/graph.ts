import type { CodeSageEngine } from '../engine';

/**
 * Графовые инструменты агента в духе Graphify: дешёвый способ узнать
 * зависимости и влияние правки без чтения всех файлов и без вызова LLM.
 */
export const graphTools = [
  {
    type: 'function' as const,
    function: {
      name: 'get_dependency_graph',
      description:
        'Строит граф импортов между файлами проекта. Дешевле, чем читать файлы: возвращает рёбра «файл -> файл».',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
  {
    type: 'function' as const,
    function: {
      name: 'get_call_graph',
      description:
        'Строит граф вызовов функций (JS/TS и Python). Помогает понять, кто кого вызывает, перед правкой.',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
  {
    type: 'function' as const,
    function: {
      name: 'get_impact_analysis',
      description:
        'Показывает прямые и транзитивные файлы, которые зависят от указанного файла. Используй перед изменением общего модуля.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Путь файла, например src/lib/format.ts' },
        },
        required: ['path'],
      },
    },
  },
];

export async function executeGraphTool(
  toolName: string,
  args: Record<string, unknown>,
  engine: CodeSageEngine,
): Promise<string> {
  if (toolName === 'get_dependency_graph') return engine.dependencyGraph();
  if (toolName === 'get_call_graph') return engine.callGraph();

  if (toolName === 'get_impact_analysis') {
    const path = typeof args.path === 'string' ? args.path : '';
    if (!path) return 'Ошибка: не указан path.';
    return engine.impactAnalysis(path);
  }

  return `Инструмент ${toolName} не найден.`;
}
