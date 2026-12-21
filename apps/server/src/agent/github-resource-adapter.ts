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

export interface GitHubReadOnlyResourceAdapterOptions {
  token?: string;
  apiBaseUrl?: string;
  fetcher?: SafeFetcher;
  fetchDependencies?: SafeFetchDependencies;
  maxResponseBytes?: number;
  maxFileBytes?: number;
  maxContentChars?: number;
  timeoutMs?: number;
  now?: () => number;
}

export interface GitHubReadOnlyResourceAdapter {
  readFile(input: GitHubReadFileInput): Promise<GitHubReadFileResult>;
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

function encodePath(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}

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
  const maxFileBytes = options.maxFileBytes ?? 256 * 1024;
  const maxContentChars = options.maxContentChars ?? 20_000;
  const timeoutMs = options.timeoutMs ?? 15_000;
  const now = options.now ?? Date.now;
  const commitCache = new Map<string, string>();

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
  ): Promise<string> {
    const key = `${owner}/${repository}@${ref}`;
    const cached = commitCache.get(key);
    if (cached) return cached;
    const url = `${apiBaseUrl}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}/commits/${encodeURIComponent(ref)}`;
    const payload = (await getJson(url, 64 * 1024)) as {
      sha?: unknown;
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
    const sha = payload.sha.toLowerCase();
    commitCache.set(key, sha);
    return sha;
  }

  return {
    async readFile(input) {
      const [owner, repositoryName] = validateRepositoryId(input.repository);
      validateRef(input.ref);
      validateRepoPath(input.path);
      const repository = `${owner}/${repositoryName}`;
      const commitSha = await resolveCommit(owner, repositoryName, input.ref);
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
  };
}
