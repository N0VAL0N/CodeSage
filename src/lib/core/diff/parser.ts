import type { CodePatch, ParsedAIResponse } from '../types';

const PATCH_REGEX = /<<<<<<< SEARCH[^\n]*\n([\s\S]*?)\n=======\n([\s\S]*?)\n>>>>>>> REPLACE/g;

/** Строка с путём к файлу перед блоком: `src/App.tsx`, **src/App.tsx**, // src/app.py */
const FILE_PATH_LINE =
  /^[ \t]*(?:[*_]{0,2})(?:`{0,3})?(?:\/\/|#)?[ \t]*([\w.\-@/\\]+\.(?:[cm]?[jt]sx?|py|rs|go|cc|cpp|c|h|hpp|json|md|css|html?))[ \t]*:?[ \t]*(?:`{0,3})?(?:[*_]{0,2})[ \t]*$/;

const FENCE_LINE = /^[ \t]*`{3,}[\w+-]*[ \t]*$/;

interface TextLine {
  text: string;
  start: number;
  end: number;
}

function toLines(text: string): TextLine[] {
  const lines: TextLine[] = [];
  let offset = 0;

  for (const raw of text.split('\n')) {
    lines.push({ text: raw, start: offset, end: offset + raw.length });
    offset += raw.length + 1;
  }

  return lines;
}

function lineIndexAt(lines: TextLine[], offset: number): number {
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    if (lines[index].start <= offset) return index;
  }
  return 0;
}

/**
 * Cline-формат: путь к файлу стоит строкой (или в ```-заборе) прямо перед блоком.
 * Возвращает путь и границы блока вместе с этой обвязкой, чтобы не мусорить в тексте ответа.
 */
function findPatchTarget(
  lines: TextLine[],
  firstLine: number,
  lastLine: number,
): { filePath: string | null; head: number; tail: number } {
  let head = firstLine;
  let cursor = firstLine - 1;

  // ```tsx — забор над блоком (когда путь не указан)
  if (cursor >= 0 && FENCE_LINE.test(lines[cursor].text)) {
    head = cursor;
    cursor -= 1;
  }

  let filePath: string | null = null;
  if (cursor >= 0) {
    const match = FILE_PATH_LINE.exec(lines[cursor].text);
    if (match) {
      filePath = match[1].replace(/\\/g, '/').replace(/^\.\//, '');
      head = cursor;

      if (cursor - 1 >= 0 && FENCE_LINE.test(lines[cursor - 1].text)) {
        head = cursor - 1;
      }
    }
  }

  let tail = lastLine;
  if (tail + 1 < lines.length && FENCE_LINE.test(lines[tail + 1].text)) {
    tail += 1;
  }

  return { filePath, head, tail };
}

function withoutRanges(text: string, ranges: Array<[number, number]>): string {
  let result = text;

  for (const [start, end] of [...ranges].sort((left, right) => right[0] - left[0])) {
    result = result.slice(0, start) + result.slice(end);
  }

  return result;
}

export function parseAIResponse(response: string): ParsedAIResponse {
  // Переводы строк приводим заранее: иначе регулярка не видит блоки из Windows-чата.
  const normalized = response.replace(/\r\n/g, '\n');
  const lines = toLines(normalized);
  const patches: CodePatch[] = [];
  const ranges: Array<[number, number]> = [];

  PATCH_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = PATCH_REGEX.exec(normalized)) !== null) {
    const firstLine = lineIndexAt(lines, match.index);
    const lastLine = lineIndexAt(lines, match.index + match[0].length);
    const target = findPatchTarget(lines, firstLine, lastLine);

    patches.push({
      search: match[1],
      replace: match[2],
      explanation: '',
      ...(target.filePath ? { filePath: target.filePath } : {}),
    });

    ranges.push([lines[target.head].start, lines[target.tail].end]);
  }

  const cleanText = withoutRanges(normalized, ranges)
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return { text: cleanText, patches };
}
