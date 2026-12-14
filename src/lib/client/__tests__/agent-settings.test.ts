import { describe, expect, it } from "vitest";

import {
  AGENT_SETTINGS_STORAGE_KEY,
  DEFAULT_AGENT_SETTINGS,
  normalizeAgentSettings,
  parseAgentSettings,
  requiresToolApproval,
} from "../agent-settings";

describe("настройки агента", () => {
  it("хранит ключ agent-settings и включает живое применение правок по умолчанию", () => {
    expect(AGENT_SETTINGS_STORAGE_KEY).toBe("agent-settings");
    expect(DEFAULT_AGENT_SETTINGS).toEqual({
      autoApproveEdits: true,
      autoApproveCommands: false,
      autoApproveTools: false,
    });
  });

  it("терпит пустое значение, битый JSON и неверные типы", () => {
    expect(parseAgentSettings(null)).toEqual(DEFAULT_AGENT_SETTINGS);
    expect(parseAgentSettings("{не json")).toEqual(DEFAULT_AGENT_SETTINGS);
    expect(parseAgentSettings("[]")).toEqual(DEFAULT_AGENT_SETTINGS);
    expect(
      parseAgentSettings(
        JSON.stringify({ autoApproveEdits: "yes", autoApproveCommands: true, autoApproveTools: 1 }),
      ),
    ).toEqual({
      autoApproveEdits: true,
      autoApproveCommands: true,
      autoApproveTools: false,
    });
  });

  it("нормализует частичный патч поверх значений по умолчанию", () => {
    expect(normalizeAgentSettings({ autoApproveCommands: true })).toEqual({
      autoApproveEdits: true,
      autoApproveCommands: true,
      autoApproveTools: false,
    });
  });

  it("безопасные инструменты не требуют подтверждения", () => {
    const settings = { autoApproveEdits: false, autoApproveCommands: false, autoApproveTools: false };

    for (const tool of ["read_file", "search_code", "find_symbol", "git_status", "git_log", "browser_snapshot"]) {
      expect(requiresToolApproval(tool, settings)).toBe(false);
    }
  });

  it("команды и изменяющие инструменты зависят от своих переключателей", () => {
    const locked = { autoApproveEdits: false, autoApproveCommands: false, autoApproveTools: false };
    const unlocked = { autoApproveEdits: false, autoApproveCommands: true, autoApproveTools: true };

    expect(requiresToolApproval("run_terminal_command", locked)).toBe(true);
    expect(requiresToolApproval("run_terminal_command", unlocked)).toBe(false);
    expect(requiresToolApproval("create_file", locked)).toBe(true);
    expect(requiresToolApproval("create_file", unlocked)).toBe(false);
    expect(requiresToolApproval("git_commit", locked)).toBe(true);
    expect(requiresToolApproval("start_preview", locked)).toBe(true);
    expect(requiresToolApproval("start_preview", unlocked)).toBe(false);
  });
});
