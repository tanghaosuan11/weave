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
  writeFileSync(join(root, "src/lines.ts"), "one\ntwo\nthree\nfour\n");
  writeFileSync(join(root, "docs/readme.md"), "# Readme\n");
  writeFileSync(join(root, "long.txt"), "x".repeat(25_000));
  writeFileSync(join(root, "big.dat"), Buffer.alloc(600 * 1024, "a"));
  const largeLines = Array.from(
    { length: 6000 },
    (_, index) => `line ${index + 1} ${"x".repeat(80)}`,
  ).join("\n");
  writeFileSync(join(root, "large-lines.txt"), largeLines);
  writeFileSync(join(root, "binary.dat"), Buffer.from([1, 0, 2, 3]));
  const outsideRaw = mkdtempSync(join(tmpdir(), "weave-local-outside-"));
  const outsideFile = join(outsideRaw, "outside-target.ts");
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
    const adapter = createLocalCodeReadOnlyResourceAdapter({
      now: () => 500,
    });
    try {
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
        "src/lines.ts",
      ]);
      expect(scoped.truncated).toBe(false);
    } finally {
      adapter.dispose();
      workspace.cleanup();
    }
  });

  it("reads text files with hashes, truncation, and safety rejections", async () => {
    const workspace = createWorkspace();
    const adapter = createLocalCodeReadOnlyResourceAdapter({
      now: () => 900,
    });
    try {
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
        startLine: 1,
        endLine: 1,
        totalLines: 1,
        fetchedAt: 900,
      });

      const truncated = await adapter.readFile({
        root: workspace.root,
        path: "long.txt",
        maxChars: 1000,
      });
      expect(truncated.truncated).toBe(true);
      expect(truncated.content).toHaveLength(1000);

      const range = await adapter.readFile({
        root: workspace.root,
        path: "src/lines.ts",
        startLine: 2,
        endLine: 3,
      });
      expect(range).toMatchObject({
        path: "src/lines.ts",
        content: "two\nthree",
        startLine: 2,
        endLine: 3,
        totalLines: 4,
        truncated: false,
        contentSha256: createHash("sha256")
          .update("one\ntwo\nthree\nfour\n")
          .digest("hex"),
      });

      const largeRange = await adapter.readFile({
        root: workspace.root,
        path: "large-lines.txt",
        startLine: 5999,
        endLine: 5999,
      });
      expect(largeRange).toMatchObject({
        startLine: 5999,
        endLine: 5999,
        totalLines: 6000,
        truncated: false,
      });
      expect(largeRange.content).toMatch(/^line 5999 x+$/);

      await expect(
        adapter.readFile({
          root: workspace.root,
          path: "src/lines.ts",
          startLine: 3,
          endLine: 2,
        }),
      ).rejects.toMatchObject({ code: "INVALID_LINE_RANGE" });
      await expect(
        adapter.readFile({
          root: workspace.root,
          path: "src/lines.ts",
          startLine: 99,
        }),
      ).rejects.toMatchObject({ code: "LINE_OUT_OF_RANGE" });
      await expect(
        adapter.readFile({
          root: workspace.root,
          path: "src/lines.ts",
          endLine: 0,
        }),
      ).rejects.toMatchObject({ code: "INVALID_LINE_RANGE" });

      await expect(
        adapter.readFile({ root: workspace.root, path: "binary.dat" }),
      ).rejects.toMatchObject({ code: "BINARY_FILE" });
      await expect(
        adapter.readFile({ root: workspace.root, path: "escape.ts" }),
      ).rejects.toMatchObject({ code: "SYMLINK_BLOCKED" });
      await expect(
        adapter.readFile({
          root: workspace.root,
          path: "linked-dir/outside-target.ts",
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
      adapter.dispose();
      workspace.cleanup();
    }
  });

  it("streams line ranges for large files while hashing the full content", async () => {
    const workspace = createWorkspace();
    const adapter = createLocalCodeReadOnlyResourceAdapter({
      now: () => 321,
    });
    try {
      const lines = Array.from(
        { length: 50_000 },
        (_, index) => `line ${index + 1} ${"x".repeat(80)}`,
      );
      const content = `${lines.join("\n")}\n`;
      const hugePath = join(workspace.root, "huge-lines.txt");
      writeFileSync(hugePath, content);
      const range = await adapter.readFile({
        root: workspace.root,
        path: "huge-lines.txt",
        startLine: 49_999,
        endLine: 50_000,
      });
      expect(range).toEqual({
        path: "huge-lines.txt",
        sizeBytes: Buffer.byteLength(content),
        content: `${lines[49_998]}\n${lines[49_999]}`,
        truncated: false,
        contentSha256: createHash("sha256").update(content).digest("hex"),
        startLine: 49_999,
        endLine: 50_000,
        totalLines: 50_000,
        fetchedAt: 321,
      });
      await expect(
        adapter.readFile({ root: workspace.root, path: "huge-lines.txt" }),
      ).rejects.toMatchObject({ code: "FILE_TOO_LARGE" });
    } finally {
      adapter.dispose();
      workspace.cleanup();
    }
  });

  it("restarts after idle shutdown, times out, and rejects after dispose", async () => {
    const workspace = createWorkspace();
    const reusable = createLocalCodeReadOnlyResourceAdapter({
      idleTimeoutMs: 5,
      now: () => 42,
    });
    const impatient = createLocalCodeReadOnlyResourceAdapter({
      timeoutMs: 1,
    });
    try {
      const first = await reusable.list({
        root: workspace.root,
        pathPrefixes: ["src"],
      });
      expect(first.entries.length).toBeGreaterThan(0);
      await new Promise((resolve) => setTimeout(resolve, 30));
      const afterIdle = await reusable.list({
        root: workspace.root,
        pathPrefixes: ["src"],
      });
      expect(afterIdle.entries.map((entry) => entry.path)).toEqual([
        "src",
        "src/app.ts",
        "src/lines.ts",
      ]);
      await expect(
        impatient.list({ root: workspace.root }),
      ).rejects.toMatchObject({ code: "WORKER_TIMEOUT" });
      reusable.dispose();
      await expect(
        reusable.list({ root: workspace.root }),
      ).rejects.toMatchObject({ code: "WORKER_DISPOSED" });
    } finally {
      reusable.dispose();
      impatient.dispose();
      workspace.cleanup();
    }
  });

  it("aborts active and queued operations and recovers with a fresh worker", async () => {
    const workspace = createWorkspace();
    const adapter = createLocalCodeReadOnlyResourceAdapter({
      now: () => 7,
    });
    try {
      const preAborted = new AbortController();
      preAborted.abort();
      await expect(
        adapter.list(
          { root: workspace.root },
          { signal: preAborted.signal },
        ),
      ).rejects.toMatchObject({ code: "WORKER_ABORTED" });

      const activeController = new AbortController();
      const active = adapter.list(
        { root: workspace.root, pathPrefixes: ["src"] },
        { signal: activeController.signal },
      );
      const queuedController = new AbortController();
      const queued = adapter.readFile(
        { root: workspace.root, path: "src/app.ts" },
        { signal: queuedController.signal },
      );
      queuedController.abort();
      await expect(queued).rejects.toMatchObject({ code: "WORKER_ABORTED" });
      activeController.abort();
      await expect(active).rejects.toMatchObject({ code: "WORKER_ABORTED" });

      const after = await adapter.search({
        root: workspace.root,
        query: "three",
      });
      expect(after.matches[0]?.path).toBe("src/lines.ts");
      expect(after.fetchedAt).toBe(7);
    } finally {
      adapter.dispose();
      workspace.cleanup();
    }
  });

  it("blocks sensitive files and excluded directories consistently across list, read, and search", async () => {
    const workspace = createWorkspace();
    const adapter = createLocalCodeReadOnlyResourceAdapter({
      now: () => 1234,
    });
    try {
      writeFileSync(join(workspace.root, ".env"), "TOPSECRET_ENV=1\n");
      writeFileSync(
        join(workspace.root, ".env.production"),
        "TOPSECRET_PROD=1\n",
      );
      writeFileSync(
        join(workspace.root, ".env.example"),
        "PUBLIC_EXAMPLE=1\n",
      );
      mkdirSync(join(workspace.root, ".ssh"), { recursive: true });
      writeFileSync(
        join(workspace.root, ".ssh/id_rsa"),
        "TOPSECRET_PRIVATE_KEY\n",
      );
      writeFileSync(
        join(workspace.root, "src/credentials.json"),
        '{"token":"TOPSECRET_CREDENTIAL"}\n',
      );
      writeFileSync(
        join(workspace.root, "src/secrets.yaml"),
        "token: TOPSECRET_YAML\n",
      );
      writeFileSync(
        join(workspace.root, "src/service-account.json"),
        '{"key":"TOPSECRET_SERVICE_ACCOUNT"}\n',
      );
      mkdirSync(join(workspace.root, "node_modules/pkg"), { recursive: true });
      writeFileSync(
        join(workspace.root, "node_modules/pkg/index.js"),
        "TOPSECRET_DEPENDENCY\n",
      );
      mkdirSync(join(workspace.root, ".git"), { recursive: true });
      writeFileSync(
        join(workspace.root, ".git/config"),
        "TOPSECRET_GIT\n",
      );

      const listed = await adapter.list({ root: workspace.root, maxEntries: 500 });
      const listedPaths = listed.entries.map((entry) => entry.path);
      expect(listedPaths).toContain(".env.example");
      expect(listedPaths).toContain("src/app.ts");
      for (const blocked of [
        ".env",
        ".env.production",
        ".ssh",
        ".ssh/id_rsa",
        "src/credentials.json",
        "src/secrets.yaml",
        "src/service-account.json",
        "node_modules",
        "node_modules/pkg/index.js",
        ".git",
        ".git/config",
      ]) {
        expect(listedPaths).not.toContain(blocked);
      }

      for (const blocked of [
        ".env",
        ".env.production",
        ".ssh/id_rsa",
        "src/credentials.json",
        "src/secrets.yaml",
        "src/service-account.json",
      ]) {
        await expect(
          adapter.readFile({ root: workspace.root, path: blocked }),
        ).rejects.toMatchObject({ code: "SENSITIVE_PATH_BLOCKED" });
      }
      for (const excluded of [
        "node_modules/pkg/index.js",
        ".git/config",
      ]) {
        await expect(
          adapter.readFile({ root: workspace.root, path: excluded }),
        ).rejects.toMatchObject({ code: "PATH_EXCLUDED" });
      }
      await expect(
        adapter.readFile({ root: workspace.root, path: ".env.example" }),
      ).resolves.toMatchObject({ content: "PUBLIC_EXAMPLE=1\n" });

      const searched = await adapter.search({
        root: workspace.root,
        query: "TOPSECRET",
        pathPrefixes: ["src"],
      });
      expect(searched.matches).toEqual([]);
      expect(searched.skippedSensitiveFiles).toBe(3);
      expect(searched.skippedExcludedDirectories).toBe(0);

      const allSearch = await adapter.search({
        root: workspace.root,
        query: "TOPSECRET",
      });
      expect(allSearch.matches).toEqual([]);
      expect(allSearch.skippedSensitiveFiles).toBe(5);
      expect(allSearch.skippedExcludedDirectories).toBe(3);
    } finally {
      adapter.dispose();
      workspace.cleanup();
    }
  });

  it("searches text literally with bounded discovery results and skips excluded files", async () => {
    const workspace = createWorkspace();
    const adapter = createLocalCodeReadOnlyResourceAdapter({
      now: () => 1234,
    });
    try {
      mkdirSync(join(workspace.root, "node_modules"), { recursive: true });
      writeFileSync(
        join(workspace.root, "node_modules/dep.js"),
        "mode = 'safe';",
      );
      mkdirSync(join(workspace.root, ".git"), { recursive: true });
      writeFileSync(
        join(workspace.root, ".git/config"),
        "mode = 'safe';",
      );

      const result = await adapter.search({
        root: workspace.root,
        query: "SAFE",
      });
      expect(result).toMatchObject({
        fetchedAt: 1234,
        skippedLargeFiles: 2,
        skippedBinaryFiles: 1,
        skippedSymlinks: 2,
        skippedExcludedDirectories: 2,
      });
      expect(result.truncated).toBe(true);
      expect(result.matches).toEqual([
        {
          path: "src/app.ts",
          line: 1,
          column: workspace.appContent.toLowerCase().indexOf("safe") + 1,
          excerpt: "export const mode = 'safe';",
        },
      ]);
      expect(result.scannedFiles).toBeGreaterThan(0);
      expect(result.scannedBytes).toBeGreaterThan(0);

      const scoped = await adapter.search({
        root: workspace.root,
        query: "three",
        caseSensitive: true,
        pathPrefixes: ["src"],
      });
      expect(scoped.matches).toEqual([
        {
          path: "src/lines.ts",
          line: 3,
          column: 1,
          excerpt: "three",
        },
      ]);

      const caseMiss = await adapter.search({
        root: workspace.root,
        query: "SAFE",
        caseSensitive: true,
      });
      expect(caseMiss.matches).toEqual([]);
      expect(caseMiss.truncated).toBe(true);
      expect(caseMiss.skippedLargeFiles).toBe(2);

      const limited = await adapter.search({
        root: workspace.root,
        query: "one",
        pathPrefixes: ["src"],
        limit: 1,
      });
      expect(limited.matches).toHaveLength(1);
      expect(limited.truncated).toBe(true);

      const skippedLarge = await adapter.search({
        root: workspace.root,
        query: "line 5999",
      });
      expect(skippedLarge.matches).toEqual([]);
      expect(skippedLarge.truncated).toBe(true);
      expect(skippedLarge.skippedLargeFiles).toBe(2);

      const concurrent = await Promise.all([
        adapter.list({ root: workspace.root, pathPrefixes: ["src"] }),
        adapter.search({ root: workspace.root, query: "three" }),
        adapter.readFile({
          root: workspace.root,
          path: "src/app.ts",
          startLine: 1,
          endLine: 1,
        }),
      ]);
      expect(concurrent[0].entries.map((entry) => entry.path)).toEqual([
        "src",
        "src/app.ts",
        "src/lines.ts",
      ]);
      expect(concurrent[1].matches[0]?.path).toBe("src/lines.ts");
      expect(concurrent[2].content).toBe("export const mode = 'safe';");
      expect(concurrent[2].fetchedAt).toBe(1234);

      adapter.dispose();
      await expect(
        adapter.list({ root: workspace.root }),
      ).rejects.toMatchObject({ code: "WORKER_DISPOSED" });
    } finally {
      adapter.dispose();
      workspace.cleanup();
    }
  });
});
