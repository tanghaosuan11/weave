import { describe, expect, it } from "vitest";
import { buildDiscussionSynthesisSystemPrompt } from "./prompts.js";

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
