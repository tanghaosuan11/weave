import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  LocalWorkspaceScopeError,
  resolveLocalWorkspaceScopes,
} from "./local-workspace-scopes.js";

function expectScopeError(
  task: () => unknown,
  code: LocalWorkspaceScopeError["code"],
) {
  try {
    task();
  } catch (error) {
    expect(error).toBeInstanceOf(LocalWorkspaceScopeError);
    expect((error as LocalWorkspaceScopeError).code).toBe(code);
    return;
  }
  throw new Error("Expected LocalWorkspaceScopeError");
}

describe("local workspace scopes", () => {
  it("canonicalizes roots, normalizes path prefixes, and records approval", () => {
    const rawRoot = mkdtempSync(join(tmpdir(), "weave-local-scope-"));
    try {
      const root = realpathSync(rawRoot);
      const scopes = resolveLocalWorkspaceScopes(
        [
          {
            id: "local",
            root: rawRoot,
            paths: ["/src/"],
            authorizeReadOnly: true,
          },
        ],
        () => 777,
      );
      expect(scopes).toEqual([
        {
          kind: "local_workspace",
          id: "local",
          root,
          paths: ["src"],
          approval: {
            kind: "local_workspace_read_only",
            approvedAt: 777,
          },
        },
      ]);
    } finally {
      rmSync(rawRoot, { recursive: true, force: true });
    }
  });

  it("rejects invalid roots, broad roots, duplicate ids, and bad path scopes", () => {
    const rawRoot = mkdtempSync(join(tmpdir(), "weave-local-scope-"));
    try {
      const file = join(rawRoot, "file.txt");
      writeFileSync(file, "x");
      expectScopeError(
        () =>
          resolveLocalWorkspaceScopes([
            { id: "local", root: "relative", authorizeReadOnly: true },
          ]),
        "INVALID_LOCAL_WORKSPACE",
      );
      expectScopeError(
        () =>
          resolveLocalWorkspaceScopes([
            { id: "local", root: file, authorizeReadOnly: true },
          ]),
        "ROOT_NOT_DIRECTORY",
      );
      expectScopeError(
        () =>
          resolveLocalWorkspaceScopes([
            { id: "local", root: "/", authorizeReadOnly: true },
          ]),
        "ROOT_TOO_BROAD",
      );
      expectScopeError(
        () =>
          resolveLocalWorkspaceScopes([
            { id: "local", root: rawRoot, authorizeReadOnly: true },
            { id: "local", root: rawRoot, authorizeReadOnly: true },
          ]),
        "DUPLICATE_WORKSPACE_ID",
      );
      expectScopeError(
        () =>
          resolveLocalWorkspaceScopes([
            {
              id: "local",
              root: rawRoot,
              paths: ["../secret"],
              authorizeReadOnly: true,
            },
          ]),
        "INVALID_PATH_SCOPE",
      );
      expectScopeError(
        () =>
          resolveLocalWorkspaceScopes([
            {
              id: "local",
              root: rawRoot,
              authorizeReadOnly: false as never,
            },
          ]),
        "INVALID_LOCAL_WORKSPACE",
      );
    } finally {
      rmSync(rawRoot, { recursive: true, force: true });
    }
  });
});
