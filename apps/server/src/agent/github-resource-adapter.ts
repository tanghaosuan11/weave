import { createHash } from "node:crypto";
import { ExternalResourceError } from "./resource-errors.js";
import {
  assertSafeExternalUrl,
  safeFetchText,
  type SafeFetchDependencies,
  type SafeFetchOptions,
  type SafeFetchResponse,
} from "./safe-fetch.js";

export type SafeFetcher = (
  url: string,
  options?: SafeFetchOptions,
  dependencies?: SafeFetchDependencies,
) => Promise<SafeFetchResponse>;

export interface GitHubReadFileInput {
  repository: string;
  ref: string;
  path: string;
  /** Optional Run identifier used to pin mutable refs per Run. */
  runId?: string;
}

export interface GitHubReadFileResult {
  repository: string;
  ref: string;
  commitSha: string;
  path: string;
  blobSha: string;
  contentSha256: string;
  sizeBytes: number;
  content: string;
  truncated: boolean;
  htmlUrl: string;
  fetchedAt: number;
}

export interface GitHubReadTreeInput {
  repository: string;
  ref: string;
  pathPrefixes?: string[];
  offset?: number;
  maxEntries?: number;
  /** Optional Run identifier used to pin mutable refs per Run. */
  runId?: string;
}

export interface GitHubTreeEntry {
  path: string;
  type: string;
  mode: string;
  sha: string;
  size?: number;
}

export interface GitHubReadTreeResult {
  repository: string;
  ref: string;
  commitSha: string;
  treeSha: string;
  entries: GitHubTreeEntry[];
  offset: number;
  limit: number;
  totalEntries: number;
  nextOffset?: number;
  truncated: boolean;
  fetchedAt: number;
}

export interface GitHubSearchCodeInput {
  repository: string;
  query: string;
  pathPrefixes?: string[];
  limit?: number;
}

export interface GitHubCodeSearchItem {
  name: string;
  path: string;
  sha: string;
  htmlUrl?: string;
}

export interface GitHubSearchCodeResult {
  repository: string;
  query: string;
  items: GitHubCodeSearchItem[];
  truncated: boolean;
  fetchedAt: number;
}

export interface GitHubReadOnlyResourceAdapterOptions {
  token?: string;
  apiBaseUrl?: string;
  fetcher?: SafeFetcher;
  fetchDependencies?: SafeFetchDependencies;
  maxResponseBytes?: number;
  maxTreeResponseBytes?: number;
  maxTreeEntries?: number;
  maxFileBytes?: number;
  maxContentChars?: number;
  timeoutMs?: number;
  now?: () => number;
}

export interface GitHubReadOnlyResourceAdapter {
  readFile(input: GitHubReadFileInput): Promise<GitHubReadFileResult>;
  readTree(input: GitHubReadTreeInput): Promise<GitHubReadTreeResult>;
  searchCode(input: GitHubSearchCodeInput): Promise<GitHubSearchCodeResult>;
  getDefaultBranch(repository: string): Promise<string>;
}

const REPOSITORY_PART_PATTERN = /^[A-Za-z0-9_.-]+$/;

function validateRepositoryId(repository: string): [string, string] {
  const parts = repository.split("/");
  if (parts.length !== 2) {
    throw new ExternalResourceError(
      "INVALID_REPOSITORY",
      "GitHub repository must be in owner/name form",
    );
  }
  const [owner, name] = parts as [string, string];
  if (
    !REPOSITORY_PART_PATTERN.test(owner) ||
    !REPOSITORY_PART_PATTERN.test(name) ||
    owner === "." ||
    owner === ".." ||
    name === "." ||
    name === ".."
  ) {
    throw new ExternalResourceError(
      "INVALID_REPOSITORY",
      "GitHub repository name contains unsupported characters",
    );
  }
  return [owner, name];
}

function validateRepoPath(path: string): void {
  if (
    path.length === 0 ||
    path.length > 500 ||
    path.startsWith("/") ||
    path.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(path)
  ) {
    throw new ExternalResourceError(
      "INVALID_PATH",
      "GitHub file path is invalid",
    );
  }
  const segments = path.split("/");
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
    throw new ExternalResourceError(
      "INVALID_PATH",
      "GitHub file path escapes the repository scope",
    );
  }
}

function validateRef(ref: string): void {
  if (
    ref.length === 0 ||
    ref.length > 200 ||
    /[\u0000-\u0020\u007f]/.test(ref)
  ) {
    throw new ExternalResourceError("INVALID_REF", "Git ref is invalid");
  }
}

function validateSearchQuery(query: string): void {
  if (
    query.length === 0 ||
    query.length > 200 ||
    /[\u0000-\u001f\u007f]/.test(query)
  ) {
    throw new ExternalResourceError(
      "INVALID_QUERY",
      "GitHub code search query is invalid",
    );
  }
}

function normalizePathPrefix(prefix: string): string {
  const normalized = prefix.trim().replace(/^\/+|\/+$/g, "");
  if (
    normalized.length === 0 ||
    normalized.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(normalized) ||
    normalized
      .split("/")
      .some(
        (segment) =>
          segment === "" || segment === "." || segment === "..",
      )
  ) {
    throw new ExternalResourceError(
      "INVALID_PATH",
      "GitHub path prefix is invalid",
    );
  }
  return normalized;
}

function matchesPathPrefixes(
  path: string,
  prefixes: string[] | undefined,
): boolean {
  if (!prefixes || prefixes.length === 0) return true;
  return prefixes.some(
    (prefix) => path === prefix || path.startsWith(`${prefix}/`),
  );
}

function encodePath(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}

interface ResolvedCommitInfo {
  commitSha: string;
  treeSha?: string;
}

const MAX_COMMIT_CACHE_ENTRIES = 500;

export function createGitHubReadOnlyResourceAdapter(
  options: GitHubReadOnlyResourceAdapterOptions = {},
): GitHubReadOnlyResourceAdapter {
  const apiBaseUrl = (options.apiBaseUrl ?? "https://api.github.com").replace(
    /\/+$/,
    "",
  );
  assertSafeExternalUrl(`${apiBaseUrl}/`);
  const fetcher = options.fetcher ?? safeFetchText;
  const token = options.token?.trim();
  const maxResponseBytes = options.maxResponseBytes ?? 1_500_000;
  const maxTreeResponseBytes = options.maxTreeResponseBytes ?? 4_000_000;
  const maxTreeEntries = options.maxTreeEntries ?? 400;
  const maxFileBytes = options.maxFileBytes ?? 256 * 1024;
  const maxContentChars = options.maxContentChars ?? 20_000;
  const timeoutMs = options.timeoutMs ?? 15_000;
  const now = options.now ?? Date.now;
  const commitCache = new Map<string, ResolvedCommitInfo>();

  function headers(): Record<string, string> {
    return {
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
      "user-agent": "weave/0.1",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    };
  }

  async function getJson(
    url: string,
    maxBytes = maxResponseBytes,
  ): Promise<unknown> {
    const response = await fetcher(
      url,
      {
        headers: headers(),
        maxBytes,
        maxRedirects: 3,
        timeoutMs,
      },
      options.fetchDependencies,
    );
    if (response.status === 404) {
      throw new ExternalResourceError(
        "NOT_FOUND",
        "GitHub resource was not found",
      );
    }
    if (response.status === 401 || response.status === 403) {
      throw new ExternalResourceError(
        "ACCESS_DENIED",
        "GitHub denied access to the resource",
      );
    }
    if (response.status < 200 || response.status >= 300) {
      throw new ExternalResourceError(
        "HTTP_ERROR",
        `GitHub request failed with HTTP ${response.status}`,
      );
    }
    if (response.truncated) {
      throw new ExternalResourceError(
        "RESPONSE_TRUNCATED",
        "GitHub response exceeded the allowed size",
      );
    }
    try {
      return JSON.parse(response.body) as unknown;
    } catch {
      throw new ExternalResourceError(
        "INVALID_RESPONSE",
        "GitHub returned an invalid JSON response",
      );
    }
  }

  async function resolveCommit(
    owner: string,
    repository: string,
    ref: string,
    runId?: string,
  ): Promise<ResolvedCommitInfo> {
    // Mutable refs are resolved once per Run and pinned for that Run. Other
    // Runs deliberately re-resolve instead of inheriting a process-wide cache.
    const key = `${runId ?? "unscoped"}@${owner}/${repository}@${ref}`;
    const cached = commitCache.get(key);
    if (cached) return cached;
    const url = `${apiBaseUrl}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}/commits/${encodeURIComponent(ref)}`;
    // Commit payloads may include file patches; allow a larger response than
    // other JSON calls while still bounding it.
    const payload = (await getJson(
      url,
      Math.max(2_000_000, maxResponseBytes),
    )) as {
      sha?: unknown;
      commit?: { tree?: { sha?: unknown } };
    } | null;
    if (
      !payload ||
      typeof payload.sha !== "string" ||
      !/^[0-9a-f]{40}$/i.test(payload.sha)
    ) {
      throw new ExternalResourceError(
        "INVALID_RESPONSE",
        "GitHub commit response did not include a commit SHA",
      );
    }
    const treeShaCandidate = payload.commit?.tree?.sha;
    const resolved: ResolvedCommitInfo = {
      commitSha: payload.sha.toLowerCase(),
      ...(typeof treeShaCandidate === "string" &&
      /^[0-9a-f]{40}$/i.test(treeShaCandidate)
        ? { treeSha: treeShaCandidate.toLowerCase() }
        : {}),
    };
    if (commitCache.size >= MAX_COMMIT_CACHE_ENTRIES) {
      const oldest = commitCache.keys().next().value;
      if (oldest !== undefined) commitCache.delete(oldest);
    }
    commitCache.set(key, resolved);
    return resolved;
  }

  return {
    async readFile(input) {
      const [owner, repositoryName] = validateRepositoryId(input.repository);
      validateRef(input.ref);
      validateRepoPath(input.path);
      const repository = `${owner}/${repositoryName}`;
      const resolved = await resolveCommit(
        owner,
        repositoryName,
        input.ref,
        input.runId,
      );
      const commitSha = resolved.commitSha;
      const contentUrl = `${apiBaseUrl}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repositoryName)}/contents/${encodePath(input.path)}?ref=${encodeURIComponent(commitSha)}`;
      const payload = (await getJson(contentUrl)) as {
        type?: unknown;
        encoding?: unknown;
        content?: unknown;
        sha?: unknown;
        size?: unknown;
        html_url?: unknown;
      } | null;
      if (!payload || typeof payload !== "object") {
        throw new ExternalResourceError(
          "INVALID_RESPONSE",
          "GitHub content response is invalid",
        );
      }
      if (payload.type === "dir") {
        throw new ExternalResourceError(
          "NOT_A_FILE",
          "GitHub path is a directory, not a file",
        );
      }
      if (payload.type !== "file") {
        throw new ExternalResourceError(
          "INVALID_RESPONSE",
          "GitHub content response is not a file",
        );
      }
      if (
        (typeof payload.size === "number" && payload.size > maxFileBytes) ||
        (typeof payload.size !== "number" &&
          typeof payload.content === "string" &&
          payload.content.length > maxFileBytes * 2)
      ) {
        throw new ExternalResourceError(
          "FILE_TOO_LARGE",
          "GitHub file exceeds the allowed size",
        );
      }
      if (
        typeof payload.sha !== "string" ||
        !/^[0-9a-f]{40}$/i.test(payload.sha)
      ) {
        throw new ExternalResourceError(
          "INVALID_RESPONSE",
          "GitHub content response did not include a blob SHA",
        );
      }
      if (payload.encoding !== undefined && payload.encoding !== "base64") {
        throw new ExternalResourceError(
          "UNSUPPORTED_CONTENT",
          "GitHub content encoding is not supported",
        );
      }
      if (typeof payload.content !== "string") {
        throw new ExternalResourceError(
          "INVALID_RESPONSE",
          "GitHub content response did not include file content",
        );
      }
      const bytes = Buffer.from(
        payload.content.replace(/\s+/g, ""),
        "base64",
      );
      if (bytes.length > maxFileBytes) {
        throw new ExternalResourceError(
          "FILE_TOO_LARGE",
          "GitHub file exceeds the allowed size",
        );
      }
      if (bytes.includes(0)) {
        throw new ExternalResourceError(
          "UNSUPPORTED_CONTENT",
          "Binary GitHub files are not supported by this read-only tool",
        );
      }
      const contentSha256 = createHash("sha256")
        .update(bytes)
        .digest("hex");
      let content = bytes.toString("utf8");
      let truncated = false;
      if (content.length > maxContentChars) {
        content = content.slice(0, maxContentChars);
        truncated = true;
      }
      return {
        repository,
        ref: input.ref,
        commitSha,
        path: input.path,
        blobSha: payload.sha.toLowerCase(),
        contentSha256,
        sizeBytes: bytes.length,
        content,
        truncated,
        htmlUrl: `https://github.com/${owner}/${repositoryName}/blob/${commitSha}/${encodePath(input.path)}`,
        fetchedAt: now(),
      };
    },

    async readTree(input) {
      const [owner, repositoryName] = validateRepositoryId(input.repository);
      validateRef(input.ref);
      const prefixes = input.pathPrefixes?.map(normalizePathPrefix);
      const maxEntries = Math.min(
        1000,
        Math.max(1, Math.floor(input.maxEntries ?? maxTreeEntries)),
      );
      const offset = Math.min(
        1_000_000,
        Math.max(0, Math.floor(input.offset ?? 0)),
      );
      const repository = `${owner}/${repositoryName}`;
      const resolved = await resolveCommit(
        owner,
        repositoryName,
        input.ref,
        input.runId,
      );
      const treeSha = resolved.treeSha ?? resolved.commitSha;
      const treeUrl = `${apiBaseUrl}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repositoryName)}/git/trees/${encodeURIComponent(treeSha)}?recursive=1`;
      const payload = (await getJson(treeUrl, maxTreeResponseBytes)) as {
        sha?: unknown;
        tree?: unknown;
        truncated?: unknown;
      } | null;
      if (!payload || !Array.isArray(payload.tree)) {
        throw new ExternalResourceError(
          "INVALID_RESPONSE",
          "GitHub tree response is invalid",
        );
      }
      const entries: GitHubTreeEntry[] = [];
      for (const raw of payload.tree) {
        if (!raw || typeof raw !== "object") continue;
        const entry = raw as {
          path?: unknown;
          mode?: unknown;
          type?: unknown;
          sha?: unknown;
          size?: unknown;
        };
        if (
          typeof entry.path !== "string" ||
          typeof entry.mode !== "string" ||
          typeof entry.type !== "string" ||
          typeof entry.sha !== "string"
        ) {
          continue;
        }
        if (!matchesPathPrefixes(entry.path, prefixes)) continue;
        entries.push({
          path: entry.path,
          type: entry.type,
          mode: entry.mode,
          sha: entry.sha,
          ...(typeof entry.size === "number" ? { size: entry.size } : {}),
        });
      }
      entries.sort((left, right) =>
        left.path < right.path ? -1 : left.path > right.path ? 1 : 0,
      );
      const returnedTreeSha =
        typeof payload.sha === "string" && payload.sha.length > 0
          ? payload.sha
          : treeSha;
      const totalEntries = entries.length;
      const page = entries.slice(offset, offset + maxEntries);
      const nextOffset =
        offset + page.length < totalEntries
          ? offset + page.length
          : undefined;
      return {
        repository,
        ref: input.ref,
        commitSha: resolved.commitSha,
        treeSha: returnedTreeSha,
        entries: page,
        offset,
        limit: maxEntries,
        totalEntries,
        ...(nextOffset !== undefined ? { nextOffset } : {}),
        truncated: Boolean(payload.truncated) || nextOffset !== undefined,
        fetchedAt: now(),
      };
    },

    async getDefaultBranch(repositoryInput) {
      const [owner, repositoryName] = validateRepositoryId(repositoryInput);
      const url = `${apiBaseUrl}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repositoryName)}`;
      const payload = (await getJson(url, 500_000)) as {
        default_branch?: unknown;
      } | null;
      if (
        !payload ||
        typeof payload.default_branch !== "string" ||
        payload.default_branch.length === 0
      ) {
        throw new ExternalResourceError(
          "INVALID_RESPONSE",
          "GitHub repository response did not include a default branch",
        );
      }
      validateRef(payload.default_branch);
      return payload.default_branch;
    },

    async searchCode(input) {
      const [owner, repositoryName] = validateRepositoryId(input.repository);
      const query = input.query.trim();
      validateSearchQuery(query);
      if (!token) {
        throw new ExternalResourceError(
          "ACCESS_DENIED",
          "GitHub code search requires a configured GITHUB_TOKEN",
        );
      }
      const prefixes = input.pathPrefixes?.map(normalizePathPrefix);
      const limit = Math.min(
        20,
        Math.max(1, Math.floor(input.limit ?? 10)),
      );
      const repository = `${owner}/${repositoryName}`;
      const perPage = Math.min(
        100,
        prefixes && prefixes.length > 0
          ? 100
          : Math.max(limit * 2, 20),
      );
      const searchUrl = `${apiBaseUrl}/search/code?q=${encodeURIComponent(`repo:${repository} ${query}`)}&per_page=${perPage}`;
      const payload = (await getJson(searchUrl, 1_000_000)) as {
        incomplete_results?: unknown;
        items?: unknown;
      } | null;
      if (!payload || !Array.isArray(payload.items)) {
        throw new ExternalResourceError(
          "INVALID_RESPONSE",
          "GitHub code search response is invalid",
        );
      }
      const items: GitHubCodeSearchItem[] = [];
      for (const raw of payload.items) {
        if (!raw || typeof raw !== "object") continue;
        const entry = raw as {
          name?: unknown;
          path?: unknown;
          sha?: unknown;
          html_url?: unknown;
          repository?: { full_name?: unknown };
        };
        if (
          typeof entry.path !== "string" ||
          typeof entry.sha !== "string"
        ) {
          continue;
        }
        const fullName = entry.repository?.full_name;
        if (
          typeof fullName === "string" &&
          fullName.toLowerCase() !== repository.toLowerCase()
        ) {
          continue;
        }
        if (!matchesPathPrefixes(entry.path, prefixes)) continue;
        items.push({
          name:
            typeof entry.name === "string" && entry.name.length > 0
              ? entry.name
              : entry.path.split("/").pop() ?? entry.path,
          path: entry.path,
          sha: entry.sha,
          ...(typeof entry.html_url === "string"
            ? { htmlUrl: entry.html_url }
            : {}),
        });
      }
      return {
        repository,
        query,
        items: items.slice(0, limit),
        truncated:
          Boolean(payload.incomplete_results) || items.length > limit,
        fetchedAt: now(),
      };
    },
  };
}
