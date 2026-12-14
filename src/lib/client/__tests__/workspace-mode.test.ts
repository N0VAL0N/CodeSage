import { describe, expect, it } from "vitest";

import { WORKSPACE_MODE_STORAGE_KEY, parseWorkspaceMode } from "../workspace-mode";

describe("режим воркспейса", () => {
  it("хранит ключ workspace-mode и терпит мусор", () => {
    expect(WORKSPACE_MODE_STORAGE_KEY).toBe("workspace-mode");
    expect(parseWorkspaceMode("minimal")).toBe("minimal");
    expect(parseWorkspaceMode("full")).toBe("full");
    expect(parseWorkspaceMode("nope")).toBe("full");
    expect(parseWorkspaceMode(null)).toBe("full");
  });
});
