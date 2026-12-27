import { describe, expect, it } from "vitest";

import {
  MAX_PUSH_BYTES,
  MAX_PUSH_FILES,
  isPushablePath,
  isValidGithubToken,
  isWorkflowFilePath,
  measurePush,
  normalizeBranch,
  normalizeRepoName,
  parseRepoRef,
  pushLimitError,
  sanitizePushFiles,
} from "../repo";

describe("parseRepoRef", () => {
  it("понимает owner/repo и все виды ссылок на GitHub", () => {
    expect(parseRepoRef("codesage/app")).toEqual({ owner: "codesage", repo: "app" });
    expect(parseRepoRef("https://github.com/codesage/app")).toEqual({ owner: "codesage", repo: "app" });
    expect(parseRepoRef("https://github.com/codesage/app.git")).toEqual({ owner: "codesage", repo: "app" });
    expect(parseRepoRef("https://www.github.com/codesage/app/")).toEqual({ owner: "codesage", repo: "app" });
    expect(parseRepoRef("github.com/codesage/app")).toEqual({ owner: "codesage", repo: "app" });
    expect(parseRepoRef("git@github.com:codesage/app.git")).toEqual({ owner: "codesage", repo: "app" });
    expect(parseRepoRef("  codesage/app  ")).toEqual({ owner: "codesage", repo: "app" });
  });

  it("не угадывает адрес: мусор и чужие хостинги — null", () => {
    expect(parseRepoRef("")).toBeNull();
    expect(parseRepoRef("codesage")).toBeNull();
    expect(parseRepoRef("codesage/app/extra")).toBeNull();
    expect(parseRepoRef("codes age/app")).toBeNull();
    expect(parseRepoRef("https://gitlab.com/codesage/app")).toBeNull();
    expect(parseRepoRef("https://github.com/codesage/app/issues")).toBeNull();
    expect(parseRepoRef("../app")).toBeNull();
  });
});

describe("normalizeBranch", () => {
  it("снимает refs/heads и подставляет main для пустого поля", () => {
    expect(normalizeBranch("main")).toBe("main");
    expect(normalizeBranch("")).toBe("main");
    expect(normalizeBranch("  ")).toBe("main");
    expect(normalizeBranch("refs/heads/feature/x")).toBe("feature/x");
    expect(normalizeBranch("release-1.2")).toBe("release-1.2");
  });

  it("отклоняет опасные и служебные имена", () => {
    expect(normalizeBranch("HEAD")).toBeNull();
    expect(normalizeBranch("a..b")).toBeNull();
    expect(normalizeBranch("-leading")).toBeNull();
    expect(normalizeBranch("trailing/")).toBeNull();
    expect(normalizeBranch("branch.lock")).toBeNull();
    expect(normalizeBranch("имя")).toBeNull();
    expect(normalizeBranch("с пробелом")).toBeNull();
  });
});

describe("normalizeRepoName", () => {
  it("принимает имя репозитория и снимает .git на конце", () => {
    expect(normalizeRepoName("my-tg-bot")).toBe("my-tg-bot");
    expect(normalizeRepoName("  code_sage.v2  ")).toBe("code_sage.v2");
    expect(normalizeRepoName("repo.git")).toBe("repo");
  });

  it("не пропускает пустое имя, пробелы, кириллицу и слишком длинное", () => {
    expect(normalizeRepoName("")).toBeNull();
    expect(normalizeRepoName("   ")).toBeNull();
    expect(normalizeRepoName("мой-бот")).toBeNull();
    expect(normalizeRepoName("with space")).toBeNull();
    expect(normalizeRepoName("a".repeat(101))).toBeNull();
    expect(normalizeRepoName("-leading")).toBeNull();
  });
});

describe("isWorkflowFilePath", () => {
  it("видит только .github/workflows/*.yml — без них push не требует scope workflow", () => {
    expect(isWorkflowFilePath(".github/workflows/ci.yml")).toBe(true);
    expect(isWorkflowFilePath(".github/workflows/android.yaml")).toBe(true);
    expect(isWorkflowFilePath("src/workflows/ci.yml")).toBe(false);
    expect(isWorkflowFilePath(".github/dependabot.yml")).toBe(false);
    expect(isWorkflowFilePath(".github/workflows/nested/ci.yml")).toBe(false);
    expect(isWorkflowFilePath("")).toBe(false);
  });
});

describe("isPushablePath", () => {
  it("пускает исходники, документацию и workflow-файлы", () => {
    expect(isPushablePath("src/index.ts")).toBe(true);
    expect(isPushablePath("README.md")).toBe(true);
    expect(isPushablePath("package.json")).toBe(true);
    expect(isPushablePath(".github/workflows/android.yml")).toBe(true);
    expect(isPushablePath(".gitignore")).toBe(true);
  });

  it("не пускает секреты, сборки и выход за пределы проекта", () => {
    expect(isPushablePath(".env")).toBe(false);
    expect(isPushablePath("apps/web/.env.local")).toBe(false);
    expect(isPushablePath("node_modules/pkg/index.js")).toBe(false);
    expect(isPushablePath(".git/config")).toBe(false);
    expect(isPushablePath(".next/server/app.js")).toBe(false);
    expect(isPushablePath("public/monaco/vs/loader.js")).toBe(false);
    expect(isPushablePath("../secret.ts")).toBe(false);
    expect(isPushablePath("/abs/path.ts")).toBe(false);
    expect(isPushablePath("dir/./file.ts")).toBe(false);
    expect(isPushablePath("картинка.png")).toBe(false);
  });
});

describe("isValidGithubToken", () => {
  it("принимает PAT и отклоняет короткое и с пробелами", () => {
    expect(isValidGithubToken("ghp_1234567890abcdefghij")).toBe(true);
    expect(isValidGithubToken("github_pat_11ABCDEFG0_abcdefghijklmnop")).toBe(true);
    expect(isValidGithubToken("ghp_short")).toBe(false);
    expect(isValidGithubToken("ghp_1234567890 abcdefghij")).toBe(false);
    expect(isValidGithubToken("ghp-1234567890-abcdefghij")).toBe(false);
    expect(isValidGithubToken("")).toBe(false);
  });
});

describe("pushLimitError и sanitizePushFiles", () => {
  const file = (path: string, content = "x") => ({ path, content });

  it("считает байты и файлы, пустой снимок — ошибка", () => {
    expect(measurePush([file("a.ts", "привет")])).toEqual({ files: 1, bytes: 12 });
    expect(pushLimitError([])).toContain("Нечего отправлять");
    expect(pushLimitError([file("src/index.ts")])).toBeNull();
  });

  it("ловит превышение по числу файлов и по объёму", () => {
    const many = Array.from({ length: MAX_PUSH_FILES + 1 }, (_, index) => file(`src/f${index}.ts`));
    expect(pushLimitError(many)).toContain(String(MAX_PUSH_FILES));

    const huge = file("src/big.ts", "x".repeat(MAX_PUSH_BYTES + 1));
    expect(pushLimitError([huge])).toContain("КБ");
  });

  it("выбрасывает секреты и служебное, дубли схлопывает по последнему", () => {
    const clean = sanitizePushFiles([
      file(".env", "SECRET=1"),
      file("node_modules/a/index.js", "x"),
      file("src/index.ts", "old"),
      file("src/index.ts", "new"),
      file("README.md", "# ok"),
    ]);

    expect(clean).toEqual([
      { path: "src/index.ts", content: "new" },
      { path: "README.md", content: "# ok" },
    ]);
  });

  it("мусор вместо файлов не роняет фильтр", () => {
    expect(sanitizePushFiles([null as unknown as { path: string; content: string }])).toEqual([]);
  });
});
