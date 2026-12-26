import { applyPatch } from "@/lib/core/diff/applier";
import type { CodePatch } from "@/lib/core/types";

/** Минимум от песочницы: и настоящий движок, и заглушка в тестах подходят. */
export interface PatchTarget {
  readFile(path: string): Promise<string>;
  writeFile(path: string, content: string): Promise<unknown>;
}

export interface PatchOutcome {
  ok: boolean;
  error?: string;
}

/**
 * Применяет предложенный агентом патч по кнопке «Применить».
 *
 * Пустой SEARCH — это создание файла: `applyPatch` ищет блок в исходнике и на
 * пустом файле его не найдёт. Ошибка не роняет очередь патчей: она возвращается
 * как результат и показывается прямо в карточке диффа.
 */
export async function applyPatchEntry(
  target: PatchTarget,
  filePath: string,
  patch: CodePatch,
): Promise<PatchOutcome> {
  try {
    const source = await target.readFile(filePath);

    if (patch.search.trim().length === 0) {
      if (source.length > 0) {
        return {
          ok: false,
          error: `SEARCH-блок пуст, а файл ${filePath} уже существует — заменять нечего`,
        };
      }

      await target.writeFile(filePath, patch.replace);
      return { ok: true };
    }

    // filePath в самом патче: ошибка ядра называет файл, а не «где-то не нашлось».
    await target.writeFile(filePath, applyPatch(source, { ...patch, filePath }));
    return { ok: true };
  } catch (cause) {
    return { ok: false, error: cause instanceof Error ? cause.message : String(cause) };
  }
}
