import { describe, it, expect } from "vitest";

import {
  ACTION_COMMANDS,
  buildCommands,
  contourCommands,
  fileCommands,
  filterCommands,
  matchScore,
} from "../commands";

const CONTOURS = [
  { id: "learn_with_teacher", title: "Учёба с преподавателем" },
  { id: "dev_solo", title: "Разработка соло" },
];

describe("matchScore", () => {
  it("пустой запрос подходит любой команде", () => {
    expect(matchScore("Собрать проект", "")).toBe(0);
    expect(matchScore("Собрать проект", "   ")).toBe(0);
  });

  it("совпадение с начала строки выше, чем в середине", () => {
    const start = matchScore("Собрать проект", "соб") ?? 0;
    const middle = matchScore("Проект собрать", "соб") ?? 0;
    expect(start).toBeGreaterThan(middle);
  });

  it("регистр не важен", () => {
    expect(matchScore("Открыть папку", "ПАПКУ")).not.toBeNull();
  });

  it("подпоследовательность находит команду по первым буквам", () => {
    expect(matchScore("Показать файлы", "пкф")).not.toBeNull();
  });

  it("несовпадение даёт null", () => {
    expect(matchScore("Собрать проект", "zzz")).toBeNull();
  });
});

describe("filterCommands", () => {
  const commands = buildCommands({ files: ["src/App.tsx", "src/main.tsx"], contours: CONTOURS });

  it("пустой запрос отдаёт команды в исходном порядке и не больше лимита", () => {
    const result = filterCommands(commands, "", 3);
    expect(result).toHaveLength(3);
    expect(result.map((item) => item.id)).toEqual(ACTION_COMMANDS.slice(0, 3).map((item) => item.id));
  });

  it("находит файл по части пути", () => {
    const result = filterCommands(commands, "main.tsx");
    expect(result[0]?.id).toBe("file:src/main.tsx");
  });

  it("находит контур и действие по названию", () => {
    expect(filterCommands(commands, "соло")[0]?.id).toBe("contour:dev_solo");
    expect(filterCommands(commands, "чекпоинт")[0]?.id).toBe("checkpoint");
  });

  it("возвращает пустой список, если ничего не подошло", () => {
    expect(filterCommands(commands, "qwerty")).toEqual([]);
  });
});

describe("состав команд", () => {
  it("файлы получают префикс file: и не теряют путь", () => {
    expect(fileCommands(["a.ts"])).toEqual([
      { id: "file:a.ts", title: "a.ts", group: "Файлы", hint: "открыть" },
    ]);
  });

  it("контуры дают команды смены контура", () => {
    expect(contourCommands(CONTOURS).map((item) => item.id)).toEqual([
      "contour:learn_with_teacher",
      "contour:dev_solo",
    ]);
  });

  it("в учебном режиме не предлагает переход к агенту", () => {
    const commands = buildCommands({
      files: ["src/App.tsx"],
      contours: CONTOURS,
      allowAgent: false,
    });

    expect(commands.some((item) => item.id === "tab-agent")).toBe(false);
    expect(commands.some((item) => item.id === "tab-mentor")).toBe(true);
  });
});
