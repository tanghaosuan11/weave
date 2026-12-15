import { describe, expect, it } from "vitest";
import type { AnswerClaimAudit } from "@thinking/core";
import {
  buildCitationMarkdown,
  buildCitationSegments,
} from "./citation-segments";

function claim(
  text: string,
  kind: AnswerClaimAudit["provenance"]["kind"] = "board",
): AnswerClaimAudit {
  return {
    text,
    provenance:
      kind === "board"
        ? {
            kind,
            objects: [
              {
                objectId: "o1",
                revision: "r1",
                title: "Source",
              },
            ],
          }
        : kind === "inference"
          ? { kind, basedOn: [] }
          : { kind },
  };
}

describe("buildCitationSegments", () => {
  it("matches a claim across newlines and repeated spaces", () => {
    const segments = buildCitationSegments(
      "METR found a 19%\nslowdown   in real tasks.",
      [claim("METR found a 19% slowdown in real tasks")],
    );

    const cited = segments.filter((segment) => segment.claim);
    expect(cited).toHaveLength(1);
    expect(cited[0]?.text).toBe(
      "METR found a 19%\nslowdown   in real tasks",
    );
  });

  it("keeps the longer claim when spans overlap", () => {
    const segments = buildCitationSegments("AI tools slow developers down.", [
      claim("AI tools slow developers"),
      claim("slow developers"),
    ]);

    expect(segments.filter((segment) => segment.claim)).toHaveLength(1);
    expect(segments[0]?.claim?.text).toBe("AI tools slow developers");
  });

  it("marks each non-overlapping occurrence", () => {
    const segments = buildCitationSegments(
      "A. Then A.",
      [claim("A.")],
    );

    expect(segments.filter((segment) => segment.claim)).toHaveLength(2);
    expect(
      segments.filter((segment) => segment.claim).map((segment) => segment.text),
    ).toEqual(["A.", "A."]);
  });

  it("does not mark an invented quote", () => {
    const segments = buildCitationSegments("METR found 19%.", [
      claim("METR proved 50%"),
    ]);

    expect(segments).toEqual([{ text: "METR found 19%." }]);
  });

  it("handles regex special characters in claims", () => {
    const segments = buildCitationSegments(
      "Effect size 19% (CI 21%–89%).",
      [claim("19% (CI 21%–89%)")],
    );

    const cited = segments.find((segment) => segment.claim);
    expect(cited?.text).toBe("19% (CI 21%–89%)");
  });

  it("leaves text untouched when there are no claims", () => {
    expect(buildCitationSegments("plain answer", [])).toEqual([
      { text: "plain answer" },
    ]);
  });

  it("converts audited spans into markdown citation links", () => {
    expect(
      buildCitationMarkdown("**Important** fact here.", [
        claim("fact here"),
      ]),
    ).toBe("**Important** fact here[1](citation:0).");
  });
});
