import { createHash } from "node:crypto";
import { ExternalResourceError } from "./resource-errors.js";
import {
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

export interface WebPageResult {
  requestedUrl: string;
  finalUrl: string;
  status: number;
  contentType: string;
  contentSha256: string;
  content: string;
  truncated: boolean;
  fetchedAt: number;
}

export interface WebReadOnlyResourceAdapterOptions {
  fetcher?: SafeFetcher;
  fetchDependencies?: SafeFetchDependencies;
  maxBytes?: number;
  maxChars?: number;
  timeoutMs?: number;
  maxRedirects?: number;
  now?: () => number;
}

export interface WebFetchPageOptions {
  /**
   * Run-scoped navigation policy, invoked by safeFetchText for the initial
   * URL and every redirect target.
   */
  validateNavigation?: (
    url: URL,
    previousUrl?: URL,
  ) => void | Promise<void>;
}

export interface WebReadOnlyResourceAdapter {
  fetchPage(
    url: string,
    options?: WebFetchPageOptions,
  ): Promise<WebPageResult>;
}

function isTextContentType(contentType: string): boolean {
  if (contentType.startsWith("text/")) return true;
  return [
    "application/json",
    "application/xml",
    "application/xhtml+xml",
    "application/rss+xml",
    "application/atom+xml",
    "application/ld+json",
  ].includes(contentType);
}

export function createWebReadOnlyResourceAdapter(
  options: WebReadOnlyResourceAdapterOptions = {},
): WebReadOnlyResourceAdapter {
  const fetcher = options.fetcher ?? safeFetchText;
  const maxBytes = options.maxBytes ?? 256 * 1024;
  const maxChars = options.maxChars ?? 20_000;
  const timeoutMs = options.timeoutMs ?? 10_000;
  const maxRedirects = options.maxRedirects ?? 3;
  const now = options.now ?? Date.now;

  return {
    async fetchPage(url, fetchOptions) {
      const response = await fetcher(
        url,
        {
          headers: {
            accept:
              "text/html, text/plain;q=0.9, text/markdown;q=0.9, application/json;q=0.8, application/xml;q=0.7",
          },
          maxBytes,
          maxRedirects,
          timeoutMs,
          ...(fetchOptions?.validateNavigation
            ? { validateNavigation: fetchOptions.validateNavigation }
            : {}),
        },
        options.fetchDependencies,
      );
      if (response.status === 404) {
        throw new ExternalResourceError(
          "NOT_FOUND",
          "External web page was not found",
        );
      }
      if (response.status < 200 || response.status >= 300) {
        throw new ExternalResourceError(
          "HTTP_ERROR",
          `External web request failed with HTTP ${response.status}`,
        );
      }
      const contentTypeHeader = response.headers["content-type"] ?? "";
      const contentType =
        contentTypeHeader.split(";")[0]?.trim().toLowerCase() ?? "";
      if (contentType && !isTextContentType(contentType)) {
        throw new ExternalResourceError(
          "UNSUPPORTED_CONTENT_TYPE",
          `Unsupported external content type: ${contentType}`,
        );
      }
      const contentSha256 = createHash("sha256")
        .update(Buffer.from(response.body, "utf8"))
        .digest("hex");
      let content = response.body;
      let truncated = response.truncated;
      if (content.length > maxChars) {
        content = content.slice(0, maxChars);
        truncated = true;
      }
      return {
        requestedUrl: url,
        finalUrl: response.finalUrl,
        status: response.status,
        contentType: contentType || "text/plain",
        contentSha256,
        content,
        truncated,
        fetchedAt: now(),
      };
    },
  };
}
