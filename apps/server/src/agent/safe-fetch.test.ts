import { describe, expect, it } from "vitest";
import {
  assertSafeExternalUrl,
  isBlockedExternalAddress,
  safeFetchText,
  SafeFetchError,
  type RawHttpRequest,
  type RawHttpResponse,
  type ResolvedAddress,
} from "./safe-fetch.js";

const PUBLIC_ADDRESS: ResolvedAddress = {
  address: "93.184.216.34",
  family: 4,
};

function response(
  overrides: Partial<RawHttpResponse> = {},
): RawHttpResponse {
  return {
    status: 200,
    headers: { "content-type": "text/plain" },
    body: Buffer.from("ok"),
    truncated: false,
    ...overrides,
  };
}

function publicResolver(): Promise<ResolvedAddress[]> {
  return Promise.resolve([PUBLIC_ADDRESS]);
}

describe("safe external fetch", () => {
  it("rejects unsafe URLs and non-public addresses", async () => {
    const blockedUrls = [
      "http://example.com/",
      "https://user:pass@example.com/",
      "https://example.com:8443/",
      "https://localhost/",
      "https://api.localhost/",
      "https://intranet/",
      "https://metadata.google.internal/",
      "https://127.0.0.1/",
      "https://10.1.2.3/",
      "https://100.64.1.1/",
      "https://169.254.169.254/latest/meta-data",
      "https://172.16.4.5/",
      "https://192.168.1.10/",
      "https://0.0.0.0/",
      "https://[::1]/",
      "https://[fc00::1]/",
      "https://[fe80::1]/",
      "https://[::ffff:127.0.0.1]/",
      "https://2130706433/",
    ];
    let requests = 0;
    for (const url of blockedUrls) {
      await expect(
        safeFetchText(
          url,
          {},
          {
            resolveHost: publicResolver,
            request: async () => {
              requests += 1;
              return response();
            },
          },
        ),
      ).rejects.toBeInstanceOf(SafeFetchError);
    }
    expect(requests).toBe(0);
    expect(isBlockedExternalAddress("::ffff:7f00:1")).toBe(true);
    expect(isBlockedExternalAddress("::ffff:93.184.216.34")).toBe(false);
    expect(() => assertSafeExternalUrl("https://example.com/")).not.toThrow();
  });

  it("rejects a hostname when any resolved address is non-public", async () => {
    let requests = 0;
    await expect(
      safeFetchText(
        "https://public.example.com/",
        {},
        {
          resolveHost: async () => [
            PUBLIC_ADDRESS,
            { address: "10.0.0.8", family: 4 },
          ],
          request: async () => {
            requests += 1;
            return response();
          },
        },
      ),
    ).rejects.toMatchObject({ code: "SSRF_BLOCKED" });
    expect(requests).toBe(0);
  });

  it("fetches a public URL using the validated addresses", async () => {
    const seen: RawHttpRequest[] = [];
    const result = await safeFetchText(
      "https://example.com/data",
      { headers: { accept: "application/json" }, maxBytes: 1024 },
      {
        resolveHost: publicResolver,
        request: async (input) => {
          seen.push(input);
          return response({
            headers: { "content-type": "application/json" },
            body: Buffer.from('{"ok":true}'),
          });
        },
      },
    );
    expect(result.status).toBe(200);
    expect(result.body).toBe('{"ok":true}');
    expect(result.finalUrl).toBe("https://example.com/data");
    expect(seen).toHaveLength(1);
    expect(seen[0]?.addresses).toEqual([PUBLIC_ADDRESS]);
  });

  it("blocks redirects to private or metadata addresses", async () => {
    for (const target of [
      "https://169.254.169.254/latest/meta-data",
      "https://127.0.0.1/internal",
      "http://example.com/downgrade",
    ]) {
      let requests = 0;
      await expect(
        safeFetchText(
          "https://example.com/start",
          {},
          {
            resolveHost: publicResolver,
            request: async () => {
              requests += 1;
              return response({
                status: 302,
                headers: { location: target },
                body: Buffer.alloc(0),
              });
            },
          },
        ),
      ).rejects.toMatchObject({ code: expect.stringMatching(/SSRF_BLOCKED|UNSAFE_URL/) });
      expect(requests).toBe(1);
    }
  });

  it("strips sensitive headers on cross-origin redirects", async () => {
    const seen: RawHttpRequest[] = [];
    const result = await safeFetchText(
      "https://api.example.com/start",
      {
        headers: {
          authorization: "Bearer secret",
          accept: "application/json",
        },
      },
      {
        resolveHost: publicResolver,
        request: async (input) => {
          seen.push(input);
          if (seen.length === 1) {
            return response({
              status: 302,
              headers: { location: "https://raw.example.com/file" },
              body: Buffer.alloc(0),
            });
          }
          return response({ body: Buffer.from("public") });
        },
      },
    );
    expect(result.finalUrl).toBe("https://raw.example.com/file");
    expect(seen).toHaveLength(2);
    expect(seen[0]?.headers.authorization).toBe("Bearer secret");
    expect(seen[1]?.headers.authorization).toBeUndefined();
    expect(seen[1]?.headers.accept).toBe("application/json");
    expect(seen[1]?.url.hostname).toBe("raw.example.com");
  });

  it("runs navigation policy on initial URL and every redirect target", async () => {
    const seen: Array<{ url: string; previous?: string }> = [];
    let requests = 0;
    await expect(
      safeFetchText(
        "https://docs.example.com/start",
        {
          maxRedirects: 3,
          validateNavigation: (url, previous) => {
            seen.push({
              url: url.toString(),
              ...(previous ? { previous: previous.toString() } : {}),
            });
            if (url.hostname === "evil.example.org") {
              throw new Error("redirect outside Run domain scope");
            }
          },
        },
        {
          resolveHost: publicResolver,
          request: async () => {
            requests += 1;
            return response({
              status: 302,
              headers: { location: "https://evil.example.org/secret" },
              body: Buffer.alloc(0),
            });
          },
        },
      ),
    ).rejects.toThrow(/redirect outside Run domain scope/);
    expect(requests).toBe(1);
    expect(seen).toEqual([
      { url: "https://docs.example.com/start" },
      {
        url: "https://evil.example.org/secret",
        previous: "https://docs.example.com/start",
      },
    ]);
  });

  it("enforces the redirect limit", async () => {
    let requests = 0;
    await expect(
      safeFetchText(
        "https://example.com/loop",
        { maxRedirects: 2 },
        {
          resolveHost: publicResolver,
          request: async () => {
            requests += 1;
            return response({
              status: 302,
              headers: { location: "https://example.com/loop" },
              body: Buffer.alloc(0),
            });
          },
        },
      ),
    ).rejects.toMatchObject({ code: "TOO_MANY_REDIRECTS" });
    expect(requests).toBe(3);
  });

  it("propagates truncation from the transport", async () => {
    const result = await safeFetchText(
      "https://example.com/large",
      { maxBytes: 10 },
      {
        resolveHost: publicResolver,
        request: async () =>
          response({
            body: Buffer.from("0123456789"),
            truncated: true,
          }),
      },
    );
    expect(result.truncated).toBe(true);
  });
});
