import { createHash } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createLocalCodeReadOnlyResourceAdapter } from "./local-code-resource-adapter.js";

function createWorkspace() {
  const rawRoot = mkdtempSync(join(tmpdir(), "weave-local-code-"));
  const root = realpathSync(rawRoot);
  mkdirSync(join(root, "src"), { recursive: true });
  mkdirSync(join(root, "docs"), { recursive: true });
  const appContent = "export const mode = 'safe';\n";
  writeFileSync(join(root, "src/app.ts"), appContent);
  writeFileSync(join(root, "docs/readme.md"), "# Readme\n");
  writeFileSync(join(root, "long.txt"), "x".repeat(25_000));
  writeFileSync(join(root, "big.dat"), Buffer.alloc(600 * 1024, "a"));
  writeFileSync(join(root, "binary.dat"), Buffer.from([1, 0, 2, 3]));
  const outsideRaw = mkdtempSync(join(tmpdir(), "weave-local-outside-"));
  const outsideFile = join(outsideRaw, "secret.ts");
  writeFileSync(outsideFile, "outside secret");
  symlinkSync(outsideFile, join(root, "escape.ts"));
  symlinkSync(outsideRaw, join(root, "linked-dir"));
  return {
    root,
    appContent,
    appSha256: createHash("sha256")
      .update(Buffer.from(appContent, "utf8"))
      .digest("hex"),
    cleanup() {
      rmSync(rawRoot, { recursive: true, force: true });
      rmSync(outsideRaw, { recursive: true, force: true });
    },
  };
}

describe("local read-only code resource adapter", () => {
  it("lists scoped workspace entries with pagination and skips symlinks", async () => {
    const workspace = createWorkspace();
    try {
      const adapter = createLocalCodeReadOnlyResourceAdapter({
        now: () => 500,
      });
      const firstPage = await adapter.list({
        root: workspace.root,
        maxEntries: 2,
      });
      expect(firstPage).toMatchObject({
        offset: 0,
        limit: 2,
        fetchedAt: 500,
        truncated: true,
      });
      expect(firstPage.totalEntries).toBeGreaterThan(2);
      expect(firstPage.nextOffset).toBe(2);
      expect(firstPage.entries).toHaveLength(2);
      expect(
        firstPage.entries.some((entry) => entry.path === "escape.ts"),
      ).toBe(false);

      const all = await adapter.list({
        root: workspace.root,
        maxEntries: 500,
      });
      expect(all.nextOffset).toBeUndefined();
      expect(all.entries.map((entry) => entry.path)).not.toContain(
        "escape.ts",
      );
      expect(all.entries.map((entry) => entry.path)).toEqual(
        expect.arrayContaining([
          "src",
          "src/app.ts",
          "docs/readme.md",
          "long.txt",
        ]),
      );

      const scoped = await adapter.list({
        root: workspace.root,
        pathPrefixes: ["src"],
      });
      expect(scoped.entries.map((entry) => entry.path)).toEqual([
        "src",
        "src/app.ts",
      ]);
      expect(scoped.truncated).toBe(false);
    } finally {
      workspace.cleanup();
    }
  });

  it("reads text files with hashes, truncation, and safety rejections", async () => {
    const workspace = createWorkspace();
    try {
      const adapter = createLocalCodeReadOnlyResourceAdapter({
        now: () => 900,
      });
      const file = await adapter.readFile({
        root: workspace.root,
        path: "src/app.ts",
      });
      expect(file).toEqual({
        path: "src/app.ts",
        sizeBytes: Buffer.byteLength(workspace.appContent),
        content: workspace.appContent,
        truncated: false,
        contentSha256: workspace.appSha256,
        fetchedAt: 900,
      });

      const truncated = await adapter.readFile({
        root: workspace.root,
        path: "long.txt",
        maxChars: 1000,
      });
      expect(truncated.truncated).toBe(true);
      expect(truncated.content).toHaveLength(1000);

      await expect(
        adapter.readFile({ root: workspace.root, path: "binary.dat" }),
      ).rejects.toMatchObject({ code: "BINARY_FILE" });
      await expect(
        adapter.readFile({ root: workspace.root, path: "escape.ts" }),
      ).rejects.toMatchObject({ code: "SYMLINK_BLOCKED" });
      await expect(
        adapter.readFile({
          root: workspace.root,
          path: "linked-dir/secret.ts",
        }),
      ).rejects.toMatchObject({ code: "PATH_OUTSIDE_SCOPE" });
      await expect(
        adapter.readFile({ root: workspace.root, path: "../outside.ts" }),
      ).rejects.toMatchObject({ code: "INVALID_PATH" });
      await expect(
        adapter.readFile({ root: workspace.root, path: "src\\app.ts" }),
      ).rejects.toMatchObject({ code: "INVALID_PATH" });
      await expect(
        adapter.readFile({ root: workspace.root, path: "missing.ts" }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(
        adapter.readFile({ root: workspace.root, path: "big.dat" }),
      ).rejects.toMatchObject({ code: "FILE_TOO_LARGE" });
    } finally {
      workspace.cleanup();
    }
  });
});
