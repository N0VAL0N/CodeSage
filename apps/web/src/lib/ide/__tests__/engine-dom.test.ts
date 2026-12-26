import { describe, expect, it, vi } from "vitest";

import { CodeSageEngine } from "../engine";

describe("domSnapshot", () => {
  it("открывает предпросмотр и ждёт, пока мост отдаст снимок", async () => {
    const engine = new CodeSageEngine(() => {});
    let opened = 0;
    let probes = 0;

    engine.setPreviewOpener(async () => {
      opened += 1;
      return true;
    });
    engine.setDomProbe(async () => {
      probes += 1;
      return probes > 1 ? "viewport: 390×844\nbody [0]" : null;
    });

    await expect(engine.domSnapshot("mobile")).resolves.toContain("viewport: 390×844");
    expect(opened).toBe(1);
    expect(probes).toBeGreaterThanOrEqual(2);
  });

  it("если собрать предпросмотр нельзя, не ждёт таймаут", async () => {
    const engine = new CodeSageEngine(() => {});
    engine.setPreviewOpener(async () => false);
    engine.setDomProbe(async () => null);

    await expect(engine.domSnapshot()).resolves.toBeNull();
  });

  it("без моста и открывателя сразу отвечает null", async () => {
    const engine = new CodeSageEngine(() => {});
    const probe = vi.fn(async () => null);
    engine.setDomProbe(probe);

    // Без previewOpener цикл не должен крутиться до 8 секунд: спустя
    // ограниченное время возвращаем null (в тесте проверяем сам факт null).
    await expect(engine.domSnapshot()).resolves.toBeNull();
    expect(probe).toHaveBeenCalled();
  });
});
