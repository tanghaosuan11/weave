import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repoRoot = resolve(
  fileURLToPath(new URL("../../../../", import.meta.url)),
);
const coreSrc = join(repoRoot, "packages/core/src");
const serverSrc = join(repoRoot, "apps/server/src");

function sourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist") continue;
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...sourceFiles(fullPath));
    } else if (
      /\.(ts|tsx)$/.test(entry.name) &&
      !/\.test\.ts$/.test(entry.name)
    ) {
      files.push(fullPath);
    }
  }
  return files;
}

describe("architecture boundaries", () => {
  it("keeps Pi and Agent SDK imports out of packages/core", () => {
    const violations = sourceFiles(coreSrc)
      .filter((file) =>
        /@earendil-works\/pi|pi-coding-agent|pi-agent-core|pi-ai/.test(
          readFileSync(file, "utf8"),
        ),
      )
      .map((file) => relative(repoRoot, file));
    expect(violations).toEqual([]);
  });

  it("confines Pi SDK imports to the Pi runtime/model adapter files", () => {
    const allowed = new Set([
      "apps/server/src/agent/pi-runtime.ts",
      "apps/server/src/agent/pi-model.ts",
    ]);
    const violations = sourceFiles(serverSrc)
      .filter((file) =>
        /@earendil-works\/pi/.test(readFileSync(file, "utf8")),
      )
      .map((file) => relative(repoRoot, file))
      .filter((file) => !allowed.has(file));
    expect(violations).toEqual([]);
  });

  it("keeps the Pi runtime adapter free of database and query imports", () => {
    const content = readFileSync(
      join(serverSrc, "agent/pi-runtime.ts"),
      "utf8",
    );
    expect(content).not.toMatch(/infrastructure\/db|infrastructure\/queries/);
  });
});
