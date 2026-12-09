import { parseSync } from 'oxc-parser';
import type { ParsedSource, SupportedLanguage } from '../types';

/**
 * Определяет язык по расширению файла.
 * oxc-parser сам умеет инферить язык, но нам нужен
 * явный SupportedLanguage для дальнейших модулей.
 */
function detectLanguage(filePath: string): SupportedLanguage {
  const ext = filePath.split('.').pop()?.toLowerCase();

  switch (ext) {
    case 'ts':
    case 'mts':
    case 'cts':
      return 'typescript';
    case 'tsx':
      return 'tsx';
    case 'js':
    case 'jsx':
    case 'mjs':
    case 'cjs':
      return 'javascript';
    default:
      throw new Error(`Unsupported file extension: .${ext}`);
  }
}

/**
 * Парсит исходник в ESTree-совместимый AST.
 * Ошибки парсинга не выбрасываются наружу — они доступны в result.errors,
 * но для ядра (skeleton/masker) важнее сам program.
 */
export function parseSource(filePath: string, source: string): ParsedSource {
  const language = detectLanguage(filePath);
  const result = parseSync(filePath, source);

  // Если хочешь жёстко падать на синтаксических ошибках — раскомментируй:
  // if (result.errors.length > 0) {
  //   throw new Error(`Parse error in ${filePath}: ${result.errors[0].message}`);
  // }

  return {
    filePath,
    language,
    source,
    program: result.program,
    comments: result.comments || [],
  };
}