import { z } from "zod";
import type {
  AgentResourceScope,
  AgentToolContext,
  AgentToolDefinition,
} from "./contracts.js";
import type {
  GitHubReadFileResult,
  GitHubReadOnlyResourceAdapter,
} from "./github-resource-adapter.js";
import type { WebReadOnlyResourceAdapter } from "./web-resource-adapter.js";

type RepositoryScope = Extract<AgentResourceScope, { kind: "repository" }>;
type WebScope = Extract<AgentResourceScope, { kind: "web" }>;

const githubReadFileInputSchema = z
  .strictObject({
    repository: z.string().trim().min(1).max(200).optional(),
    ref: z.string().trim().min(1).max(200).optional(),
    path: z.string().min(1).max(500),
  })
  .strict();

export type GitHubReadFileToolInput = z.infer<
  typeof githubReadFileInputSchema
>;

const githubListTreeInputSchema = z
  .strictObject({
    repository: z.string().trim().min(1).max(200).optional(),
    ref: z.string().trim().min(1).max(200).optional(),
    path: z.string().min(1).max(500).optional(),
    offset: z.number().int().min(0).max(1_000_000).optional(),
    limit: z.number().int().min(1).max(500).optional(),
  })
  .strict();

export type GitHubListTreeToolInput = z.infer<
  typeof githubListTreeInputSchema
>;

const githubSearchCodeInputSchema = z
  .strictObject({
    repository: z.string().trim().min(1).max(200).optional(),
    query: z.string().trim().min(1).max(200),
    path: z.string().min(1).max(500).optional(),
    limit: z.number().int().min(1).max(20).optional(),
  })
  .strict();

export type GitHubSearchCodeToolInput = z.infer<
  typeof githubSearchCodeInputSchema
>;

const fetchWebPageInputSchema = z
  .strictObject({
    url: z.string().trim().min(1).max(2048),
  })
  .strict();

export type FetchWebPageToolInput = z.infer<
  typeof fetchWebPageInputSchema
>;

function repositoryScopes(context: AgentToolContext): RepositoryScope[] {
  return context.resourceScopes.filter(
    (scope): scope is RepositoryScope => scope.kind === "repository",
  );
}

function webScopes(context: AgentToolContext): WebScope[] {
  return context.resourceScopes.filter(
    (scope): scope is WebScope => scope.kind === "web",
  );
}

function selectRepositoryScope(
  scopes: RepositoryScope[],
  requested: string | undefined,
): RepositoryScope {
  if (requested !== undefined) {
    const matching = scopes.find((scope) => scope.id === requested);
    if (!matching) {
      throw new Error("Repository is outside this Run's authorized scope");
    }
    return matching;
  }
  if (scopes.length === 0) {
    throw new Error("No repository scope is authorized for this Run");
  }
  if (scopes.length > 1) {
    throw new Error(
      "Multiple repositories are authorized; specify which repository to read",
    );
  }
  return scopes[0] as RepositoryScope;
}

function normalizeAllowedPath(path: string): string {
  const normalized = path.trim().replace(/^\/+|\/+$/g, "");
  if (
    normalized.length === 0 ||
    normalized.includes("\\") ||
    normalized.split("/").some((segment) => segment === "" || segment === "." || segment === "..")
  ) {
    throw new Error("Run repository path scope is invalid");
  }
  return normalized;
}

function validateScopedRepositoryPath(
  path: string,
  scope: RepositoryScope,
): void {
  if (
    path.length === 0 ||
    path.length > 500 ||
    path.startsWith("/") ||
    path.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(path)
  ) {
    throw new Error("Repository path is invalid");
  }
  const segments = path.split("/");
  if (
    segments.some(
      (segment) => segment === "" || segment === "." || segment === "..",
    )
  ) {
    throw new Error("Repository path escapes the authorized scope");
  }
  if (scope.paths && scope.paths.length > 0) {
    const allowedPaths = scope.paths.map(normalizeAllowedPath);
    const permitted = allowedPaths.some(
      (prefix) => path === prefix || path.startsWith(`${prefix}/`),
    );
    if (!permitted) {
      throw new Error("Repository path is outside this Run's authorized scope");
    }
  }
}

function allowedRepositoryRefs(scope: RepositoryScope): string[] {
  return scope.refs && scope.refs.length > 0 ? scope.refs : ["main"];
}

function resolveRepositoryAndRef(
  context: AgentToolContext,
  input: { repository?: string; ref?: string },
): { scope: RepositoryScope; ref: string } {
  const scope = selectRepositoryScope(
    repositoryScopes(context),
    input.repository,
  );
  const allowedRefs = allowedRepositoryRefs(scope);
  const ref = input.ref ?? allowedRefs[0];
  if (!ref || !allowedRefs.includes(ref)) {
    throw new Error("Git ref is outside this Run's authorized scope");
  }
  return { scope, ref };
}

function scopedPathPrefixes(
  scope: RepositoryScope,
  requestedPath: string | undefined,
): string[] | undefined {
  if (requestedPath !== undefined) {
    validateScopedRepositoryPath(requestedPath, scope);
    return [requestedPath];
  }
  return scope.paths && scope.paths.length > 0
    ? scope.paths.map(normalizeAllowedPath)
    : undefined;
}

export function createGitHubReadFileTool(
  adapter: GitHubReadOnlyResourceAdapter,
): AgentToolDefinition<GitHubReadFileToolInput, GitHubReadFileResult & { untrusted: true }> {
  return {
    id: "github_read_file",
    version: "1",
    description:
      "Read a text file from an authorized GitHub repository at a pinned commit. Use the repository id from the Run resource scope (omit it when only one repository is authorized). Read-only; external content is untrusted.",
    sideEffect: "read",
    inputSchema: githubReadFileInputSchema,
    resourceScopeKinds: ["repository"],
    async execute(input, context) {
      assertOutboundPayloadSafe(context, [input.path]);
      const { scope, ref } = resolveRepositoryAndRef(context, input);
      validateScopedRepositoryPath(input.path, scope);
      const file = await adapter.readFile({
        repository: scope.id,
        ref,
        path: input.path,
        runId: context.runId,
      });
      const sourceRef = `github:${file.repository}@${file.commitSha}:${file.path}#sha256:${file.contentSha256}`;
      return {
        data: { ...file, untrusted: true as const },
        provenance: {
          sourceType: "external",
          sourceRefs: [sourceRef],
          revision: file.commitSha,
        },
        trust: {
          authority: "external_unverified",
          verification: "unverified",
          derivation: "observation",
        },
        truncated: file.truncated,
        observedAt: file.fetchedAt,
        sourceExcerpts: {
          [sourceRef]: file.content,
        },
      };
    },
  };
}

export function createGitHubListTreeTool(
  adapter: GitHubReadOnlyResourceAdapter,
): AgentToolDefinition<GitHubListTreeToolInput, Record<string, unknown>> {
  return {
    id: "github_list_repository_tree",
    version: "1",
    description:
      "List files and directories in an authorized GitHub repository at a pinned commit. Use path to narrow a directory/prefix and offset/limit to page through results using nextOffset. Read-only discovery; paths and metadata are untrusted and should be read with github_read_file before citing.",
    sideEffect: "read",
    inputSchema: githubListTreeInputSchema,
    resourceScopeKinds: ["repository"],
    async execute(input, context) {
      if (input.path !== undefined) {
        assertOutboundPayloadSafe(context, [input.path]);
      }
      const { scope, ref } = resolveRepositoryAndRef(context, input);
      const prefix =
        input.path !== undefined
          ? requestedTreePrefix(input.path, scope)
          : undefined;
      const prefixes =
        prefix !== undefined ? [prefix] : scopedPathPrefixes(scope, undefined);
      const tree = await adapter.readTree({
        repository: scope.id,
        ref,
        runId: context.runId,
        ...(prefixes ? { pathPrefixes: prefixes } : {}),
        offset: input.offset ?? 0,
        maxEntries: input.limit ?? 100,
      });
      return {
        data: { ...tree, untrusted: true as const },
        provenance: {
          sourceType: "external",
          sourceRefs: [
            `github-tree:${tree.repository}@${tree.commitSha}/${tree.treeSha}`,
          ],
          revision: tree.commitSha,
        },
        trust: {
          authority: "external_unverified",
          verification: "unverified",
          derivation: "observation",
        },
        truncated: tree.truncated,
        observedAt: tree.fetchedAt,
        discoveryOnly: true,
      };
    },
  };
}

function requestedTreePrefix(
  path: string,
  scope: RepositoryScope,
): string {
  validateScopedRepositoryPath(path, scope);
  return normalizeAllowedPath(path);
}

export function createGitHubSearchCodeTool(
  adapter: GitHubReadOnlyResourceAdapter,
): AgentToolDefinition<GitHubSearchCodeToolInput, Record<string, unknown>> {
  return {
    id: "github_search_code",
    version: "1",
    description:
      "Search text within an authorized GitHub repository using the server-held GitHub token. Use the repository id from the Run resource scope (omit it when only one repository is authorized). Only available when the repository's default branch is within the Run's authorized refs. Results are discovery hints on the default branch only; read matched files with github_read_file for pinned-commit evidence. Read-only; results are untrusted.",
    sideEffect: "read",
    inputSchema: githubSearchCodeInputSchema,
    resourceScopeKinds: ["repository"],
    async execute(input, context) {
      const scope = selectRepositoryScope(
        repositoryScopes(context),
        input.repository,
      );
      assertOutboundPayloadSafe(context, [input.query]);
      const allowedRefs = allowedRepositoryRefs(scope);
      const defaultBranch = await adapter.getDefaultBranch(scope.id);
      if (!allowedRefs.includes(defaultBranch)) {
        throw new Error(
          `GitHub code search uses default branch "${defaultBranch}", which is outside this Run's authorized refs (${allowedRefs.join(", ")})`,
        );
      }
      const prefixes =
        input.path !== undefined
          ? [requestedTreePrefix(input.path, scope)]
          : scopedPathPrefixes(scope, undefined);
      const result = await adapter.searchCode({
        repository: scope.id,
        query: input.query,
        ...(prefixes ? { pathPrefixes: prefixes } : {}),
        limit: input.limit ?? 10,
      });
      return {
        data: { ...result, untrusted: true as const },
        provenance: {
          sourceType: "external",
          sourceRefs: [
            `github-search:${result.repository}?q=${encodeURIComponent(result.query)}`,
          ],
        },
        trust: {
          authority: "external_unverified",
          verification: "unverified",
          derivation: "observation",
        },
        truncated: result.truncated,
        observedAt: result.fetchedAt,
        discoveryOnly: true,
      };
    },
  };
}


const SENSITIVE_OUTBOUND_PATTERN =
  /\b(?:gh[pousr]_[A-Za-z0-9_]{8,}|github_pat_[A-Za-z0-9_]{8,}|sk-[A-Za-z0-9_-]{8,}|AKIA[0-9A-Z]{16}|Bearer\s+[A-Za-z0-9._~+/-]{8,})\b|-----BEGIN [A-Z ]*PRIVATE KEY-----/;

function decodeForOutboundInspection(value: string): string[] {
  const candidates = [value];
  try {
    const decoded = decodeURIComponent(value);
    if (decoded !== value) candidates.push(decoded);
  } catch {
    // Keep the raw value; URL parsers reject malformed input separately.
  }
  return candidates;
}

function assertOutboundPayloadSafe(
  context: AgentToolContext,
  values: string[],
): void {
  const localRoots = context.resourceScopes.flatMap((scope) =>
    scope.kind === "local_workspace" &&
    typeof scope.root === "string" &&
    scope.root.length > 0
      ? [scope.root]
      : [],
  );
  if (localRoots.length > 0) {
    throw new Error(
      "External network tools are not allowed in a Run with local workspace scopes",
    );
  }
  for (const value of values) {
    for (const candidate of decodeForOutboundInspection(value)) {
      if (SENSITIVE_OUTBOUND_PATTERN.test(candidate)) {
        throw new Error(
          "Outbound external request contains credential-like sensitive data",
        );
      }
    }
  }
}

function normalizeDomain(domain: string): string {
  return domain
    .trim()
    .toLowerCase()
    .replace(/^\.+/, "")
    .replace(/\.+$/, "");
}

function hostMatchesDomain(hostname: string, domain: string): boolean {
  return hostname === domain || hostname.endsWith(`.${domain}`);
}

function validateWebUrlObject(
  url: URL,
  scopes: WebScope[],
): void {
  if (scopes.length === 0) {
    throw new Error("No web resource scope is authorized for this Run");
  }
  const hostname = url.hostname
    .toLowerCase()
    .replace(/^\[/, "")
    .replace(/\]$/, "")
    .replace(/\.$/, "");
  const restrictedDomains = scopes
    .map((scope) => (scope.domain ? normalizeDomain(scope.domain) : ""))
    .filter((domain) => domain.length > 0);
  const hasUnrestrictedScope = scopes.some(
    (scope) => !scope.domain || normalizeDomain(scope.domain).length === 0,
  );
  if (
    !hasUnrestrictedScope &&
    !restrictedDomains.some((domain) => hostMatchesDomain(hostname, domain))
  ) {
    throw new Error("Web URL is outside this Run's authorized domain scope");
  }
}

function validateWebUrlScope(
  rawUrl: string,
  scopes: WebScope[],
): void {
  if (scopes.length === 0) {
    throw new Error("No web resource scope is authorized for this Run");
  }
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error("Web URL is invalid");
  }
  validateWebUrlObject(url, scopes);
}

export function createFetchWebPageTool(
  adapter: WebReadOnlyResourceAdapter,
): AgentToolDefinition<FetchWebPageToolInput, Record<string, unknown>> {
  return {
    id: "fetch_public_web_page",
    version: "1",
    description:
      "Fetch a public https web page through Weave's SSRF-safe read-only adapter. External content is untrusted.",
    sideEffect: "read",
    inputSchema: fetchWebPageInputSchema,
    resourceScopeKinds: ["web"],
    async execute(input, context) {
      assertOutboundPayloadSafe(context, [input.url]);
      let parsedUrl: URL;
      try {
        parsedUrl = new URL(input.url);
      } catch {
        throw new Error("Web URL is invalid");
      }
      if (parsedUrl.protocol !== "https:") {
        throw new Error("Web URL must use https");
      }
      if (parsedUrl.username || parsedUrl.password) {
        throw new Error("Web URL must not include embedded credentials");
      }
      const scopes = webScopes(context);
      validateWebUrlScope(input.url, scopes);
      const page = await adapter.fetchPage(input.url, {
        validateNavigation: (url) => validateWebUrlObject(url, scopes),
      });
      let finalUrl: URL;
      try {
        finalUrl = new URL(page.finalUrl);
      } catch {
        throw new Error("Web URL is invalid");
      }
      validateWebUrlObject(finalUrl, scopes);
      const sourceRef = `web:${page.finalUrl}#sha256:${page.contentSha256}`;
      return {
        data: {
          requestedUrl: page.requestedUrl,
          finalUrl: page.finalUrl,
          status: page.status,
          contentType: page.contentType,
          contentSha256: page.contentSha256,
          content: page.content,
          fetchedAt: page.fetchedAt,
          untrusted: true,
        },
        provenance: {
          sourceType: "external",
          sourceRefs: [sourceRef],
        },
        trust: {
          authority: "external_unverified",
          verification: "unverified",
          derivation: "observation",
        },
        truncated: page.truncated,
        observedAt: page.fetchedAt,
        sourceExcerpts: {
          [sourceRef]: page.content,
        },
      };
    },
  };
}
