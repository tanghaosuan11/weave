import { describe, expect, it } from "vitest";
import type { TFunction } from "../../i18n";
import {
  formatHistoryBytes,
  historyChangeSummary,
  historyCommandLabel,
} from "./history-description";

const t = ((key: string, params?: Record<string, string | number>) =>
  params?.count !== undefined ? `${key}:${params.count}` : key) as TFunction;

describe("history descriptions", () => {
  it("localizes known command types and falls back to readable tokens", () => {
    expect(historyCommandLabel("move_placements", t)).toBe(
      "history.command.movePlacements",
    );
    expect(historyCommandLabel("unknown_command", t)).toBe("unknown command");
  });

  it("summarizes change counts and formats byte sizes", () => {
    expect(
      historyChangeSummary(
        { created: 2, updated: 1, deleted: 0 },
        t,
      ),
    ).toBe("history.changesCreated:2 · history.changesUpdated:1");
    expect(historyChangeSummary({ created: 0, updated: 0, deleted: 0 }, t)).toBe(
      "",
    );
    expect(formatHistoryBytes(512)).toBe("512 B");
    expect(formatHistoryBytes(2048)).toBe("2.0 KB");
    expect(formatHistoryBytes(3 * 1024 * 1024)).toBe("3.0 MB");
  });
});
