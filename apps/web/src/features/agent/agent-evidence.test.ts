import { describe, expect, it } from "vitest";
import { describeAgentEvidenceRef } from "./agent-evidence";

describe("agent evidence source descriptions", () => {
  it("describes safe Weave, GitHub, web, and local workspace refs", () => {
    expect(
      describeAgentEvidenceRef(
        "object:11111111-1111-4111-8111-111111111111@rev-1",
      ),
    ).toEqual({
      kind: "weave_object",
      label: "Weave object 11111111",
      version: "rev-1",
    });
    expect(
      describeAgentEvidenceRef(
        "github:acme/demo@abcdef1234567890:src/file.ts#sha256:abc123",
      ),
    ).toEqual({
      kind: "github",
      label: "acme/demo@abcdef12 · src/file.ts",
      version: "abcdef1234567890",
    });
    expect(
      describeAgentEvidenceRef(
        "web:https://docs.example.com/guide/page?secret=ignored#sha256:deadbeef",
      ),
    ).toEqual({
      kind: "web",
      label: "docs.example.com/guide/page",
      version: "deadbeef",
    });
    expect(
      describeAgentEvidenceRef(
        "local:local:src/app.ts#sha256:1234abcd#lines:1-20",
      ),
    ).toEqual({
      kind: "local_workspace",
      label: "Local workspace local · src/app.ts",
      version: "1234abcd",
    });
  });

  it("does not expose absolute local paths or credentials from malformed refs", () => {
    const absolute = describeAgentEvidenceRef(
      "local:local:/Users/private/project/secret.ts#sha256:abcd",
    );
    expect(absolute.kind).toBe("local_workspace");
    expect(absolute.label).toBe("Local workspace local");
    expect(absolute.label).not.toContain("/Users/private");

    const traversal = describeAgentEvidenceRef(
      "local:local:../secret.ts#sha256:abcd",
    );
    expect(traversal.label).toBe("Local workspace local");

    const credentials = describeAgentEvidenceRef(
      "web:https://user:pass@example.com/page#sha256:abcd",
    );
    expect(credentials.kind).toBe("other");
    expect(credentials.label).not.toContain("pass");
  });
});
