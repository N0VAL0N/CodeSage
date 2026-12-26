/**
 * Граф кода в духе Graphify: детерминированный, без LLM и vector store.
 *
 * Два слоя:
 * - граф импортов между файлами (JS/TS, Python, Rust, Go, C/C++, C#);
 * - граф вызовов между функциями (надёжно для JS/TS и Python, остальные —
 *   по возможности), чтобы оценить последствия правки.
 *
 * Это эвристика по исходникам, а не полноценный LSP: зато работает в браузере
 * мгновенно, одинаково на клиенте и в тестах и не отправляет код в сеть.
 */

export interface GraphFile {
  path: string;
  content: string;
}

export type GraphNodeKind = 'file' | 'symbol';

export interface GraphNode {
  id: string;
  label: string;
  path: string;
  kind: GraphNodeKind;
}

export type GraphEdgeKind = 'import' | 'call';

export interface GraphEdge {
  from: string;
  to: string;
  kind: GraphEdgeKind;
}

export interface CodeGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export const GRAPH_MAX_FILES = 80;
export const GRAPH_MAX_EDGES = 240;

function normalizePath(path: string): string {
  const parts: string[] = [];
  for (const segment of path.replace(/\\/g, '/').split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') parts.pop();
    else parts.push(segment);
  }
  return parts.join('/');
}

function dirOf(path: string): string {
  return path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
}

function joinPath(dir: string, relative: string): string {
  return normalizePath(dir ? `${dir}/${relative}` : relative);
}

function extensionOf(path: string): string {
  const base = path.split('/').pop() ?? path;
  const dot = base.lastIndexOf('.');
  return dot < 0 ? '' : base.slice(dot + 1).toLowerCase();
}

function matchImport(spec: string, fromPath: string, paths: readonly string[]): string | null {
  const set = new Set(paths);
  const candidates: string[] = [];

  if (spec.startsWith('.')) {
    candidates.push(joinPath(dirOf(fromPath), spec));
  } else {
    candidates.push(normalizePath(spec));
    candidates.push(joinPath(dirOf(fromPath), spec));
    const lastDot = spec.split('.').pop();
    if (lastDot && lastDot !== spec) candidates.push(normalizePath(lastDot));
    const lastSlash = spec.split('/').pop();
    if (lastSlash && lastSlash !== spec) candidates.push(normalizePath(lastSlash));
  }

  for (const base of candidates) {
    if (set.has(base)) return base;
    for (const suffix of ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json', '.css', '.py', '.rs', '.go', '.c', '.h', '.cpp', '.hpp', '.cs']) {
      if (set.has(base + suffix)) return base + suffix;
    }
    for (const index of ['index.ts', 'index.tsx', 'index.js', 'index.jsx', 'index.py', 'mod.rs']) {
      const candidate = base.endsWith('/') ? `${base}${index}` : `${base}/${index}`;
      if (set.has(candidate)) return candidate;
    }
  }

  return null;
}

function extractImportSpecs(file: GraphFile): string[] {
  const specs: string[] = [];
  const source = file.content;
  const ext = extensionOf(file.path);

  if (['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'mts', 'cts'].includes(ext)) {
    for (const match of source.matchAll(/(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g)) {
      specs.push(match[1]);
    }
    for (const match of source.matchAll(/(?:import|require)\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      specs.push(match[1]);
    }
  } else if (ext === 'py') {
    for (const line of source.split('\n')) {
      const fromMatch = /^\s*from\s+([.\w]+)\s+import\s+/.exec(line);
      if (fromMatch) {
        specs.push(fromMatch[1]);
        continue;
      }
      const importMatch = /^\s*import\s+([\w.]+)/.exec(line);
      if (importMatch) specs.push(importMatch[1]);
    }
  } else if (ext === 'rs') {
    for (const match of source.matchAll(/^\s*(?:use|mod)\s+([\w:]+)/gm)) {
      specs.push(match[1].replace(/::/g, '/'));
    }
  } else if (ext === 'go') {
    for (const match of source.matchAll(/^\s*import\s+(?:[\w.]+\s+)?["']([^"']+)["']/gm)) {
      specs.push(match[1]);
    }
  } else if (['c', 'h', 'cpp', 'cc', 'cxx', 'hpp', 'hh'].includes(ext)) {
    for (const match of source.matchAll(/^\s*#include\s+["<]([^">]+)[">]/gm)) {
      specs.push(match[1]);
    }
  } else if (ext === 'cs') {
    for (const match of source.matchAll(/^\s*using\s+([\w.]+)\s*;/gm)) {
      specs.push(match[1]);
    }
  }

  return specs;
}

export function buildDependencyGraph(files: readonly GraphFile[]): CodeGraph {
  const limited = files.slice(0, GRAPH_MAX_FILES);
  const paths = limited.map((file) => normalizePath(file.path));
  const nodes: GraphNode[] = limited.map((file, index) => ({
    id: `file:${paths[index]}`,
    label: paths[index].split('/').pop() ?? paths[index],
    path: paths[index],
    kind: 'file',
  }));
  const edges: GraphEdge[] = [];
  const seen = new Set<string>();

  for (const file of limited) {
    const path = normalizePath(file.path);
    for (const spec of extractImportSpecs({ ...file, path })) {
      const target = matchImport(spec, path, paths);
      if (!target || target === path) continue;
      const key = `${path}\u0000${target}`;
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push({ from: `file:${path}`, to: `file:${target}`, kind: 'import' });
      if (edges.length >= GRAPH_MAX_EDGES) return { nodes, edges };
    }
  }

  return { nodes, edges };
}

export interface ImpactResult {
  target: string;
  direct: string[];
  transitive: string[];
}

export function impactAnalysis(files: readonly GraphFile[], targetPath: string): ImpactResult {
  const graph = buildDependencyGraph(files);
  const target = normalizePath(targetPath);
  const reverse = new Map<string, string[]>();

  for (const edge of graph.edges) {
    const from = edge.from.replace(/^file:/, '');
    const to = edge.to.replace(/^file:/, '');
    const list = reverse.get(to);
    if (list) list.push(from);
    else reverse.set(to, [from]);
  }

  const direct = [...new Set(reverse.get(target) ?? [])].sort();
  const transitive: string[] = [];
  const visited = new Set<string>([target, ...direct]);
  const queue = [...direct];

  while (queue.length > 0) {
    const current = queue.shift() as string;
    for (const dependent of reverse.get(current) ?? []) {
      if (visited.has(dependent)) continue;
      visited.add(dependent);
      transitive.push(dependent);
      queue.push(dependent);
    }
  }

  return { target, direct, transitive: transitive.sort() };
}

export interface FunctionBlock {
  name: string;
  body: string;
}

function braceBlock(source: string, openIndex: number): string {
  let depth = 0;
  for (let index = openIndex; index < source.length; index += 1) {
    const char = source[index];
    if (char === '{') depth += 1;
    else if (char === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(openIndex + 1, index);
    }
  }
  return source.slice(openIndex + 1);
}

function extractJsBlocks(source: string): FunctionBlock[] {
  const blocks: FunctionBlock[] = [];
  const pattern =
    /(?:export\s+)?(?:async\s+)?function\s+(\w+)\s*\([^)]*\)[^{]*\{|(?:const|let|var)\s+(\w+)\s*=\s*(?:async\s*)?\([^)]*\)\s*=>\s*\{/g;
  for (const match of source.matchAll(pattern)) {
    const name = match[1] ?? match[2];
    if (!name) continue;
    const open = source.indexOf('{', match.index ?? 0);
    if (open >= 0) blocks.push({ name, body: braceBlock(source, open) });
  }
  return blocks;
}

function extractPythonBlocks(source: string): FunctionBlock[] {
  const lines = source.split('\n');
  const blocks: FunctionBlock[] = [];

  for (let index = 0; index < lines.length; index += 1) {
    const match = /^(\s*)def\s+(\w+)\s*\(/.exec(lines[index]);
    if (!match) continue;
    const indent = match[1].length;
    const body: string[] = [];
    for (let cursor = index + 1; cursor < lines.length; cursor += 1) {
      const line = lines[cursor];
      if (line.trim().length === 0) {
        body.push(line);
        continue;
      }
      const currentIndent = line.length - line.trimStart().length;
      if (currentIndent <= indent) break;
      body.push(line);
    }
    blocks.push({ name: match[2], body: body.join('\n') });
  }

  return blocks;
}

export function extractFunctionBlocks(file: GraphFile): FunctionBlock[] {
  const ext = extensionOf(file.path);
  if (['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'mts', 'cts'].includes(ext)) {
    return extractJsBlocks(file.content);
  }
  if (ext === 'py') return extractPythonBlocks(file.content);
  return [];
}

function symbolId(path: string, name: string, duplicate: number): string {
  return `symbol:${path}#${name}${duplicate > 0 ? `#${duplicate}` : ''}`;
}

export function buildCallGraph(files: readonly GraphFile[]): CodeGraph {
  const limited = files.slice(0, GRAPH_MAX_FILES);
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const byName = new Map<string, string[]>();
  const blocks: Array<{ id: string; block: FunctionBlock }> = [];

  for (const file of limited) {
    const path = normalizePath(file.path);
    const counts = new Map<string, number>();
    for (const block of extractFunctionBlocks({ ...file, path })) {
      if (nodes.length >= GRAPH_MAX_FILES * 2) break;
      const duplicate = counts.get(block.name) ?? 0;
      counts.set(block.name, duplicate + 1);
      const id = symbolId(path, block.name, duplicate);
      nodes.push({ id, label: block.name, path, kind: 'symbol' });
      const list = byName.get(block.name);
      if (list) list.push(id);
      else byName.set(block.name, [id]);
      blocks.push({ id, block });
    }
  }

  const seen = new Set<string>();
  for (const { id, block } of blocks) {
    for (const [name, ids] of byName) {
      if (name === block.name || name.length < 3) continue;
      if (!new RegExp(`\\b${name}\\b`).test(block.body)) continue;
      for (const target of ids) {
        if (target === id) continue;
        const key = `${id}\u0000${target}`;
        if (seen.has(key)) continue;
        seen.add(key);
        edges.push({ from: id, to: target, kind: 'call' });
        if (edges.length >= GRAPH_MAX_EDGES) return { nodes, edges };
      }
    }
  }

  return { nodes, edges };
}

export function graphPaths(graph: CodeGraph): string[] {
  return graph.nodes.filter((node) => node.kind === 'file').map((node) => node.path);
}

export function formatDependencyGraph(graph: CodeGraph, limit = 120): string {
  if (graph.edges.length === 0) {
    return 'Граф импортов пуст: относительных импортов между файлами не найдено.';
  }

  const lines = graph.edges
    .slice(0, limit)
    .map((edge) => `${edge.from.replace(/^file:/, '')} -> ${edge.to.replace(/^file:/, '')}`);
  const tail = graph.edges.length > limit ? `\n… ещё ${graph.edges.length - limit} связей` : '';
  return `Импорты (${graph.edges.length}):\n${lines.join('\n')}${tail}`;
}

export function formatCallGraph(graph: CodeGraph, limit = 120): string {
  if (graph.edges.length === 0) {
    return 'Граф вызовов пуст: связанных функций не найдено (уверенно строятся JS/TS и Python).';
  }

  const label = (id: string) => id.replace(/^symbol:/, '').replace(/#/g, ':');
  const lines = graph.edges.slice(0, limit).map((edge) => `${label(edge.from)} -> ${label(edge.to)}`);
  const tail = graph.edges.length > limit ? `\n… ещё ${graph.edges.length - limit} вызовов` : '';
  return `Вызовы (${graph.edges.length}):\n${lines.join('\n')}${tail}`;
}

export function formatImpact(result: ImpactResult): string {
  if (result.direct.length === 0 && result.transitive.length === 0) {
    return `Файл ${result.target} ни от кого не зависит по импортам: правка локальна.`;
  }

  const lines = [
    `Влияние правки ${result.target}:`,
    `Прямые зависимости (${result.direct.length}): ${result.direct.join(', ') || '—'}`,
    `Транзитивные (${result.transitive.length}): ${result.transitive.join(', ') || '—'}`,
  ];
  return lines.join('\n');
}


