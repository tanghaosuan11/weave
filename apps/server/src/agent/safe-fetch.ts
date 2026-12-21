import { lookup as dnsLookup } from "node:dns/promises";
import { request as httpsRequest } from "node:https";
import {
  BlockList,
  connect as netConnect,
  isIP,
  type Socket as NetSocket,
} from "node:net";
import { connect as tlsConnect, type TLSSocket } from "node:tls";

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
  /**
   * Additional navigation policy (for example Run-level domain scopes).
   * Called before the initial request and every redirect target, after SSRF
   * URL validation so both constraints must pass.
   */
  validateNavigation?: (
    url: URL,
    previousUrl?: URL,
  ) => void | Promise<void>;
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

interface HttpProxyConfig {
  host: string;
  port: number;
  authHeader?: string;
}

function isProxyBypassed(hostname: string, noProxy: string): boolean {
  const host = hostname.toLowerCase();
  for (const rawEntry of noProxy.split(",")) {
    const entry = rawEntry.trim().toLowerCase();
    if (!entry) continue;
    if (entry === "*") return true;
    const withoutScheme = entry.replace(/^https?:\/\//, "");
    const entryHost = (withoutScheme.split(":")[0] ?? "").replace(
      /^\*?\./,
      "",
    );
    if (!entryHost) continue;
    if (host === entryHost || host.endsWith(`.${entryHost}`)) return true;
  }
  return false;
}

function resolveHttpProxy(targetUrl: URL): HttpProxyConfig | null {
  const env = process.env;
  const rawProxy =
    env.https_proxy ||
    env.HTTPS_PROXY ||
    env.http_proxy ||
    env.HTTP_PROXY;
  if (!rawProxy?.trim()) return null;
  const targetHost = normalizeHostname(targetUrl.hostname);
  if (isProxyBypassed(targetHost, env.no_proxy || env.NO_PROXY || "")) {
    return null;
  }
  let proxyUrl: URL;
  try {
    proxyUrl = new URL(rawProxy.trim());
  } catch {
    return null;
  }
  if (proxyUrl.protocol !== "http:") return null;
  const port = proxyUrl.port ? Number(proxyUrl.port) : 80;
  if (!proxyUrl.hostname || !Number.isFinite(port) || port <= 0) return null;
  const authHeader =
    proxyUrl.username || proxyUrl.password
      ? `Basic ${Buffer.from(
          `${decodeURIComponent(proxyUrl.username)}:${decodeURIComponent(proxyUrl.password)}`,
        ).toString("base64")}`
      : undefined;
  return {
    host: normalizeHostname(proxyUrl.hostname),
    port,
    ...(authHeader ? { authHeader } : {}),
  };
}

function connectTcp(
  host: string,
  port: number,
  signal: AbortSignal,
): Promise<NetSocket> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new SafeFetchError("TIMEOUT", "External request timed out"));
      return;
    }
    const socket = netConnect({ host, port });
    let settled = false;
    const cleanup = () => {
      socket.off("connect", onConnect);
      socket.off("error", onError);
      signal.removeEventListener("abort", onAbort);
    };
    const onConnect = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(socket);
    };
    const onError = (error: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };
    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      socket.destroy();
      reject(new SafeFetchError("TIMEOUT", "External request timed out"));
    };
    socket.once("connect", onConnect);
    socket.once("error", onError);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function readProxyConnectResponse(
  socket: NetSocket,
  signal: AbortSignal,
): Promise<{ head: string; rest: Buffer }> {
  return new Promise((resolve, reject) => {
    let buffer = Buffer.alloc(0);
    const cleanup = () => {
      socket.off("data", onData);
      socket.off("error", onError);
      socket.off("end", onEnd);
      signal.removeEventListener("abort", onAbort);
    };
    const onError = (error: Error) => {
      cleanup();
      reject(error);
    };
    const onEnd = () => {
      cleanup();
      reject(
        new SafeFetchError("NETWORK_ERROR", "Proxy closed the connection"),
      );
    };
    const onAbort = () => {
      cleanup();
      socket.destroy();
      reject(new SafeFetchError("TIMEOUT", "External request timed out"));
    };
    const onData = (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      if (buffer.length > 16 * 1024) {
        cleanup();
        socket.destroy();
        reject(
          new SafeFetchError(
            "NETWORK_ERROR",
            "Proxy CONNECT response was too large",
          ),
        );
        return;
      }
      const headerEnd = buffer.indexOf("\r\n\r\n");
      if (headerEnd === -1) return;
      cleanup();
      resolve({
        head: buffer.subarray(0, headerEnd).toString("latin1"),
        rest: buffer.subarray(headerEnd + 4),
      });
    };
    socket.on("data", onData);
    socket.once("error", onError);
    socket.once("end", onEnd);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function waitForTlsConnect(
  socket: TLSSocket,
  signal: AbortSignal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      socket.destroy();
      reject(new SafeFetchError("TIMEOUT", "External request timed out"));
      return;
    }
    let settled = false;
    const cleanup = () => {
      socket.off("secureConnect", onConnect);
      socket.off("error", onError);
      signal.removeEventListener("abort", onAbort);
    };
    const onConnect = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };
    const onError = (error: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };
    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      socket.destroy();
      reject(new SafeFetchError("TIMEOUT", "External request timed out"));
    };
    socket.once("secureConnect", onConnect);
    socket.once("error", onError);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

async function openProxyTunnel(
  input: RawHttpRequest,
  proxy: HttpProxyConfig,
  signal: AbortSignal,
): Promise<TLSSocket> {
  const targetHost = normalizeHostname(input.url.hostname);
  const chosen = input.addresses[0];
  if (!chosen) {
    throw new SafeFetchError(
      "NETWORK_ERROR",
      "No validated address available",
    );
  }
  const targetAuthority =
    chosen.family === 6
      ? `[${chosen.address}]:443`
      : `${chosen.address}:443`;
  const proxySocket = await connectTcp(proxy.host, proxy.port, signal);
  try {
    proxySocket.write(
      [
        `CONNECT ${targetAuthority} HTTP/1.1`,
        `Host: ${targetHost}:443`,
        ...(proxy.authHeader
          ? [`Proxy-Authorization: ${proxy.authHeader}`]
          : []),
        "Proxy-Connection: Keep-Alive",
        "",
        "",
      ].join("\r\n"),
    );
    const { head, rest } = await readProxyConnectResponse(
      proxySocket,
      signal,
    );
    const statusLine = head.split("\r\n")[0] ?? "";
    if (!/^HTTP\/1\.[01]\s+200\b/i.test(statusLine)) {
      throw new SafeFetchError("NETWORK_ERROR", "Proxy CONNECT failed");
    }
    if (rest.length > 0) proxySocket.unshift(rest);
    const tlsSocket = tlsConnect({
      socket: proxySocket,
      ...(isIP(targetHost) === 0 ? { servername: targetHost } : {}),
      rejectUnauthorized: true,
      ALPNProtocols: ["http/1.1"],
    });
    await waitForTlsConnect(tlsSocket, signal);
    return tlsSocket;
  } catch (error) {
    proxySocket.destroy();
    throw error;
  }
}

async function defaultRequest(
  input: RawHttpRequest,
): Promise<RawHttpResponse> {
  const timeoutController = new AbortController();
  const timer = setTimeout(() => {
    timeoutController.abort();
  }, input.timeoutMs);
  timer.unref?.();
  const signal = input.signal
    ? AbortSignal.any([input.signal, timeoutController.signal])
    : timeoutController.signal;

  try {
    const proxy = resolveHttpProxy(input.url);
    const tunnel = proxy
      ? await openProxyTunnel(input, proxy, signal)
      : null;
    return await new Promise<RawHttpResponse>((resolve, reject) => {
      let settled = false;
      let responseDone = false;

      const rejectOnce = (error: unknown) => {
        if (settled) return;
        settled = true;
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
          ...(tunnel
            ? {
                agent: false,
                createConnection: () => tunnel,
              }
            : {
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
                    callback(
                      new Error("No validated address available"),
                      "",
                      4,
                    );
                    return;
                  }
                  callback(null, chosen.address, chosen.family as 4 | 6);
                },
              }),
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
            resolve({
              status,
              headers: response.headers,
              body: Buffer.concat(chunks),
              truncated,
            });
          };

          response.on("data", (chunk: Buffer | string) => {
            if (truncated || responseDone) return;
            const buffer = Buffer.isBuffer(chunk)
              ? chunk
              : Buffer.from(chunk);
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
            else
              rejectOnce(
                new SafeFetchError(
                  "NETWORK_ERROR",
                  "External response stream failed",
                ),
              );
          });
        },
      );

      request.on("timeout", () => {
        request.destroy(
          new SafeFetchError("TIMEOUT", "External request timed out"),
        );
      });
      request.on("error", (error) => rejectOnce(error));
      request.end();
    });
  } catch (error) {
    if (error instanceof SafeFetchError) throw error;
    throw new SafeFetchError(
      signal.aborted ? "TIMEOUT" : "NETWORK_ERROR",
      signal.aborted
        ? "External request timed out"
        : "External network request failed",
    );
  } finally {
    clearTimeout(timer);
  }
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
  await options.validateNavigation?.(currentUrl);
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
      await options.validateNavigation?.(nextUrl, currentUrl);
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
