import { realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, parse } from "node:path";
import type { AgentResourceScope } from "./contracts.js";

export interface LocalWorkspaceScopeRequest {
  id: string;
  root: string;
  paths?: string[];
  authorizeReadOnly: true;
}

export type LocalWorkspaceResourceScope = Extract<
  AgentResourceScope,
  { kind: "local_workspace" }
>;

export class LocalWorkspaceScopeError extends Error {
  readonly code:
    | "INVALID_LOCAL_WORKSPACE"
    | "ROOT_NOT_FOUND"
    | "ROOT_NOT_DIRECTORY"
    | "ROOT_TOO_BROAD"
    | "INVALID_PATH_SCOPE"
    | "DUPLICATE_WORKSPACE_ID";

  constructor(code: LocalWorkspaceScopeError["code"], message: string) {
    super(message);
    this.name = "LocalWorkspaceScopeError";
    this.code = code;
  }
}

function normalizeAllowedPath(path: string): string {
  const normalized = path.trim().replace(/^\/+|\/+$/g, "");
  if (
    normalized.length === 0 ||
    normalized.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(normalized) ||
    normalized
      .split("/")
      .some((segment) => segment === "" || segment === "." || segment === "..")
  ) {
    throw new LocalWorkspaceScopeError(
      "INVALID_PATH_SCOPE",
      "Local workspace path scope is invalid",
    );
  }
  return normalized;
}

/**
 * Resolve server-owned local workspace scopes. The client request only
 * expresses explicit read-only authorization; the canonical root and approval
 * timestamp are computed server-side and persisted in the TaskManifest.
 */
export function resolveLocalWorkspaceScopes(
  inputs: LocalWorkspaceScopeRequest[] | undefined,
  now: () => number = Date.now,
): LocalWorkspaceResourceScope[] {
  if (!inputs || inputs.length === 0) return [];
  const seenIds = new Set<string>();
  const scopes: LocalWorkspaceResourceScope[] = [];
  const approvedAt = now();
  for (const input of inputs) {
    if (input.authorizeReadOnly !== true) {
      throw new LocalWorkspaceScopeError(
        "INVALID_LOCAL_WORKSPACE",
        "Explicit read-only local workspace authorization is required",
      );
    }
    if (seenIds.has(input.id)) {
      throw new LocalWorkspaceScopeError(
        "DUPLICATE_WORKSPACE_ID",
        `Duplicate local workspace id: ${input.id}`,
      );
    }
    seenIds.add(input.id);
    if (!isAbsolute(input.root) || input.root.includes("\0")) {
      throw new LocalWorkspaceScopeError(
        "INVALID_LOCAL_WORKSPACE",
        "Local workspace root must be an absolute path",
      );
    }
    let canonicalRoot: string;
    try {
      canonicalRoot = realpathSync(input.root);
    } catch {
      throw new LocalWorkspaceScopeError(
        "ROOT_NOT_FOUND",
        "Local workspace root does not exist",
      );
    }
    let stat;
    try {
      stat = statSync(canonicalRoot);
    } catch {
      throw new LocalWorkspaceScopeError(
        "ROOT_NOT_FOUND",
        "Local workspace root does not exist",
      );
    }
    if (!stat.isDirectory()) {
      throw new LocalWorkspaceScopeError(
        "ROOT_NOT_DIRECTORY",
        "Local workspace root must be a directory",
      );
    }
    if (
      canonicalRoot === parse(canonicalRoot).root ||
      canonicalRoot === realpathSync(homedir())
    ) {
      throw new LocalWorkspaceScopeError(
        "ROOT_TOO_BROAD",
        "Local workspace root is too broad; choose a project folder",
      );
    }
    const paths = input.paths?.map(normalizeAllowedPath);
    scopes.push({
      kind: "local_workspace",
      id: input.id,
      root: canonicalRoot,
      ...(paths && paths.length > 0 ? { paths } : {}),
      approval: {
        kind: "local_workspace_read_only",
        approvedAt,
      },
    });
  }
  return scopes;
}
