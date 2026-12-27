import { pickRulePaths, type ProjectRuleFile } from "@/lib/core/agent/project-rules";

/**
 * Правила проекта из песочницы: `AGENTS.md`, `HARDCODE.md`, `.codesage/rules.md`.
 *
 * Читаем только корень воркспейса и только три известных имени: агент получает
 * конвенции репозитория в первом же запросе, не тратя раунд на `read_file`.
 * Файла нет — правил нет: это штатная ситуация, а не ошибка.
 */
export async function readProjectRules(
  files: readonly string[],
  readFile: (path: string) => Promise<string>,
): Promise<ProjectRuleFile[]> {
  const paths = pickRulePaths(files);
  if (paths.length === 0) return [];

  const rules: ProjectRuleFile[] = [];

  for (const path of paths) {
    try {
      const content = await readFile(path);
      if (content.trim().length > 0) rules.push({ path, content });
    } catch {
      // Файл могли удалить между списком и чтением: правило просто не уходит.
    }
  }

  return rules;
}
