import { describe, expect, it } from "vitest";
import {
  buildDiscussionSynthesisSystemPrompt,
  buildSystemPrompt,
} from "./prompts.js";

describe("buildDiscussionSynthesisSystemPrompt", () => {
  it("states the allowed relation types and requires source indexes", () => {
    const prompt = buildDiscussionSynthesisSystemPrompt();
    expect(prompt).toContain(
      "Allowed relation types: supports, contradicts, causes, depends_on, related_to, part_of.",
    );
    expect(prompt).toContain(
      "Every relation MUST include type and sourceMessageIndexes",
    );
  });
});

describe("buildSystemPrompt", () => {
  it("distinguishes user messages from prior assistant output", () => {
    for (const mode of ["answer", "propose"] as const) {
      const prompt = buildSystemPrompt(mode);
      expect(prompt).toContain(
        "In recentMessages, role user is the user's own message or position; role assistant is prior AI output, not user endorsement or confirmation.",
      );
    }
  });
});
