import { lookup as dnsLookup } from "node:dns/promises";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP } from "node:net";

export type SafeFetchErrorCode =
  | "INVALID_URL"
  | "UNSAFE_URL"
  | "SSRF_BLOCKED"
  | "DNS_FAILED"
  | "INVALID_REDIRECT"
  | "TOO_MANY_REDIRECTS"
  | "TIMEOUT"
  | "NETWORK_ERROR";

export class SafeFetchError extends Error {
  readonly code: SafeFetchErrorCode;

  constructor(code: SafeFetchErrorCode, message: string) {
    super(message);
    this.name = "SafeFetchError";
    this.code = code;
  }
}

export interface ResolvedAddress {
  address: string;
  family: number;
}

export interface RawHttpRequest {
  url: URL;
  addresses: ResolvedAddress[];
  headers: Record<string, string>;
  timeoutMs: number;
  maxBytes: number;
  signal?: AbortSignal;
}

export interface RawHttpResponse {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: Buffer;
  truncated: boolean;
}

export interface SafeFetchOptions {
  headers?: Record<string, string>;
  maxBytes?: number;
  maxRedirects?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface SafeFetchDependencies {
  resolveHost?: (hostname: string) => Promise<ResolvedAddress[]>;
  request?: (input: RawHttpRequest) => Promise<RawHttpResponse>;
}

export interface SafeFetchResponse {
  requestedUrl: string;
  finalUrl: string;
  status: number;
  headers: Record<string, string>;
  body: string;
  truncated: boolean;
}

const blockedAddresses = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  blockedAddresses.addSubnet(network, prefix, "ipv4");
}
for (const [network, prefix] of [
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
  ["2001:db8::", 32],
  ["64:ff9b::", 96],
  ["2002::", 16],
] as const) {
  blockedAddresses.addSubnet(network, prefix, "ipv6");
}
blockedAddresses.addAddress("::", "ipv6");
blockedAddresses.addAddress("::1", "ipv6");

const BLOCKED_HOST_SUFFIXES = [
  ".localhost",
  ".local",
  ".internal",
  ".lan",
  ".home",
  ".arpa",
];

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const SENSITIVE_HEADER_NAMES = new Set([
  "authorization",
  "proxy-authorization",
  "cookie",
]);

function normalizeHostname(hostname: string): string {
  return hostname
    .trim()
    .toLowerCase()
    .replace(/^\[/, "")
    .replace(/\]$/, "")
    .replace(/\.$/, "");
}

function isBlockedIpv4(address: string): boolean {
  return blockedAddresses.check(address, "ipv4");
}

function mappedIpv4FromIpv6(address: string): string | undefined {
  const mapped = /^::ffff:(.+)$/.exec(address);
  if (!mapped) return undefined;
  const inner = mapped[1] as string;
  if (isIP(inner) === 4) return inner;
  if (/^[0-9a-f]{1,4}:[0-9a-f]{1,4}$/.test(inner)) {
    const [highHex, lowHex] = inner.split(":");
    const high = Number.parseInt(highHex as string, 16);
    const low = Number.parseInt(lowHex as string, 16);
    return `${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`;
  }
  return undefined;
}

export function isBlockedExternalAddress(address: string): boolean {
  const bare = normalizeHostname(address.split("%")[0] ?? "");
  if (!bare) return true;
  const family = isIP(bare);
  if (family === 0) return true;
  if (family === 4) return isBlockedIpv4(bare);
  const mapped = mappedIpv4FromIpv6(bare);
  if (mapped) return isBlockedIpv4(mapped);
  return blockedAddresses.check(bare, "ipv6");
}

export function assertPublicExternalAddress(address: string): void {
  if (isBlockedExternalAddress(address)) {
    throw new SafeFetchError(
      "SSRF_BLOCKED",
      `External address is not public: ${address}`,
    );
  }
}

export function assertSafeExternalUrl(
  rawUrl: string,
  base?: URL,
): URL {
  let url: URL;
  try {
    url = base ? new URL(rawUrl, base) : new URL(rawUrl);
  } catch {
    throw new SafeFetchError("INVALID_URL", "URL is invalid");
  }
  if (url.protocol !== "https:") {
    throw new SafeFetchError(
      "UNSAFE_URL",
      "Only https URLs are allowed for external resources",
    );
  }
  if (url.username || url.password) {
    throw new SafeFetchError(
      "UNSAFE_URL",
      "URLs with embedded credentials are not allowed",
    );
  }
  if (url.port !== "" && url.port !== "443") {
    throw new SafeFetchError(
      "UNSAFE_URL",
      "Only the default https port is allowed",
    );
  }
  const host = normalizeHostname(url.hostname);
  if (!host) {
    throw new SafeFetchError("INVALID_URL", "URL hostname is missing");
  }
  const family = isIP(host);
  if (family !== 0) {
    assertPublicExternalAddress(host);
    return url;
  }
  if (
    host === "localhost" ||
    !host.includes(".") ||
    BLOCKED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))
  ) {
    throw new SafeFetchError(
      "SSRF_BLOCKED",
      "Local or private hostnames are not allowed",
    );
  }
  return url;
}

async function defaultResolveHost(
  hostname: string,
): Promise<ResolvedAddress[]> {
  const results = await dnsLookup(hostname, {
    all: true,
    verbatim: true,
  });
  return results.map((result) => ({
    address: result.address,
    family: result.family,
  }));
}

async function resolveAndValidateHost(
  url: URL,
  resolveHost: (hostname: string) => Promise<ResolvedAddress[]>,
): Promise<ResolvedAddress[]> {
  const host = normalizeHostname(url.hostname);
  const literalFamily = isIP(host);
  if (literalFamily !== 0) {
    assertPublicExternalAddress(host);
    return [{ address: host, family: literalFamily }];
  }
  let resolved: ResolvedAddress[];
  try {
    resolved = await resolveHost(host);
  } catch {
    throw new SafeFetchError("DNS_FAILED", "Could not resolve external host");
  }
  if (resolved.length === 0) {
    throw new SafeFetchError("DNS_FAILED", "External host resolved to no addresses");
  }
  for (const entry of resolved) {
    assertPublicExternalAddress(entry.address);
  }
  return resolved;
}

function normalizeHeaders(
  headers: Record<string, string | string[] | undefined>,
): Record<string, string> {
  const normalized: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    if (value === undefined) continue;
    normalized[name.toLowerCase()] = Array.isArray(value)
      ? value.join(", ")
      : value;
  }
  return normalized;
}

function stripSensitiveHeaders(
  headers: Record<string, string>,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(headers).filter(
      ([name]) => !SENSITIVE_HEADER_NAMES.has(name.toLowerCase()),
    ),
  );
}

function defaultRequest(input: RawHttpRequest): Promise<RawHttpResponse> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let responseDone = false;
    const timeoutController = new AbortController();
    const timer = setTimeout(() => {
      timeoutController.abort();
    }, input.timeoutMs);
    timer.unref?.();
    const signal = input.signal
      ? AbortSignal.any([input.signal, timeoutController.signal])
      : timeoutController.signal;

    const rejectOnce = (error: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(
        error instanceof SafeFetchError
          ? error
          : new SafeFetchError(
              signal.aborted ? "TIMEOUT" : "NETWORK_ERROR",
              signal.aborted
                ? "External request timed out"
                : "External network request failed",
            ),
      );
    };

    const request = httpsRequest(
      input.url,
      {
        method: "GET",
        headers: {
          ...input.headers,
          "accept-encoding": "identity",
        },
        signal,
        lookup: (_hostname, options, callback) => {
          const family =
            typeof options === "object" && options
              ? options.family
              : undefined;
          const chosen =
            input.addresses.find(
              (address) =>
                family === undefined ||
                family === 0 ||
                address.family === family,
            ) ?? input.addresses[0];
          if (!chosen) {
            callback(new Error("No validated address available"), "", 4);
            return;
          }
          callback(null, chosen.address, chosen.family as 4 | 6);
        },
      },
      (response) => {
        const chunks: Buffer[] = [];
        let size = 0;
        let truncated = false;
        const status = response.statusCode ?? 0;

        const complete = () => {
          if (responseDone || settled) return;
          responseDone = true;
          settled = true;
          clearTimeout(timer);
          resolve({
            status,
            headers: response.headers,
            body: Buffer.concat(chunks),
            truncated,
          });
        };

        response.on("data", (chunk: Buffer | string) => {
          if (truncated || responseDone) return;
          const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          if (size + buffer.length > input.maxBytes) {
            const remaining = Math.max(0, input.maxBytes - size);
            if (remaining > 0) chunks.push(buffer.subarray(0, remaining));
            size = input.maxBytes;
            truncated = true;
            complete();
            response.destroy();
            return;
          }
          chunks.push(buffer);
          size += buffer.length;
        });
        response.on("end", complete);
        response.on("error", () => {
          if (truncated) complete();
          else rejectOnce(new SafeFetchError("NETWORK_ERROR", "External response stream failed"));
        });
      },
    );

    request.on("timeout", () => {
      request.destroy(new SafeFetchError("TIMEOUT", "External request timed out"));
    });
    request.on("error", (error) => rejectOnce(error));
    request.end();
  });
}

/**
 * Fetch a public https resource through a server-side adapter with SSRF,
 * redirect, timeout, and response-size constraints. DNS is validated before
 * each hop and the validated IP is pinned in the default transport.
 */
export async function safeFetchText(
  input: string,
  options: SafeFetchOptions = {},
  dependencies: SafeFetchDependencies = {},
): Promise<SafeFetchResponse> {
  const maxBytes = options.maxBytes ?? 256 * 1024;
  const maxRedirects = options.maxRedirects ?? 3;
  const timeoutMs = options.timeoutMs ?? 10_000;
  const resolveHost = dependencies.resolveHost ?? defaultResolveHost;
  const request = dependencies.request ?? defaultRequest;
  let currentUrl = assertSafeExternalUrl(input);
  const originalOrigin = currentUrl.origin;
  let headers: Record<string, string> = {
    "user-agent": "weave/0.1",
    ...(options.headers ?? {}),
  };

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const addresses = await resolveAndValidateHost(currentUrl, resolveHost);
    const response = await request({
      url: currentUrl,
      addresses,
      headers,
      timeoutMs,
      maxBytes,
      ...(options.signal ? { signal: options.signal } : {}),
    });
    if (REDIRECT_STATUSES.has(response.status)) {
      if (hop === maxRedirects) {
        throw new SafeFetchError(
          "TOO_MANY_REDIRECTS",
          "External request exceeded the redirect limit",
        );
      }
      const nextHeaders = normalizeHeaders(response.headers);
      const location = nextHeaders.location;
      if (!location) {
        throw new SafeFetchError(
          "INVALID_REDIRECT",
          "Redirect response is missing a Location header",
        );
      }
      let nextUrl: URL;
      try {
        nextUrl = assertSafeExternalUrl(location, currentUrl);
      } catch (error) {
        if (error instanceof SafeFetchError && error.code === "INVALID_URL") {
          throw new SafeFetchError(
            "INVALID_REDIRECT",
            "Redirect URL is invalid",
          );
        }
        throw error;
      }
      if (nextUrl.origin !== originalOrigin) {
        headers = stripSensitiveHeaders(headers);
      }
      currentUrl = nextUrl;
      continue;
    }
    return {
      requestedUrl: input,
      finalUrl: currentUrl.toString(),
      status: response.status,
      headers: normalizeHeaders(response.headers),
      body: response.body.toString("utf8"),
      truncated: response.truncated,
    };
  }
  throw new SafeFetchError(
    "TOO_MANY_REDIRECTS",
    "External request exceeded the redirect limit",
  );
}
