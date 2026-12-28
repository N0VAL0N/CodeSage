import { describe, expect, it } from "vitest";

import { normalizeGithubLinkInput } from "../github-links";

/**
 * Привязка проекта проверяется без БД: нормализация адреса и ветки — чистая
 * функция, и именно она решает, что попадёт в `github_links`.
 */
describe("normalizeGithubLinkInput", () => {
  it("ссылку на репозиторий приводит к owner/repo, ветку по умолчанию — main", () => {
    expect(normalizeGithubLinkInput({ sessionId: "s-1", repo: "https://github.com/octocat/my-bot" })).toEqual({
      ok: true,
      value: { sessionId: "s-1", repo: "octocat/my-bot", branch: "main" },
    });
  });

  it("явную ветку сохраняет, пробелы обрезает", () => {
    expect(normalizeGithubLinkInput({ sessionId: " s-1 ", repo: " octocat/my-bot ", branch: " dev " })).toEqual({
      ok: true,
      value: { sessionId: "s-1", repo: "octocat/my-bot", branch: "dev" },
    });
  });

  it("пустой проект, мусорный репозиторий и плохая ветка отклоняются с текстом", () => {
    const noSession = normalizeGithubLinkInput({ sessionId: "", repo: "octocat/my-bot" });
    expect(noSession.ok).toBe(false);

    const badRepo = normalizeGithubLinkInput({ sessionId: "s-1", repo: "мой бот" });
    expect(badRepo.ok).toBe(false);

    const badBranch = normalizeGithubLinkInput({ sessionId: "s-1", repo: "octocat/my-bot", branch: "a..b" });
    expect(badBranch.ok).toBe(false);
    if (!badBranch.ok) expect(badBranch.error).toContain("ветк");
  });
});
