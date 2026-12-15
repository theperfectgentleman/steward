import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { requestPublicOrigin, sanitizePublicOrigin } from "./public-origin";

function request(url: string, headers: Record<string, string> = {}) {
  const map = new Map(
    Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]),
  );
  return {
    url,
    headers: { get: (name: string) => map.get(name.toLowerCase()) ?? null },
  };
}

describe("sanitizePublicOrigin", () => {
  it("rewrites the wildcard bind address to localhost over http", () => {
    assert.equal(
      sanitizePublicOrigin("https://0.0.0.0:3000"),
      "http://localhost:3000",
    );
    assert.equal(
      sanitizePublicOrigin("http://0.0.0.0:3000"),
      "http://localhost:3000",
    );
  });

  it("leaves a real host alone", () => {
    assert.equal(
      sanitizePublicOrigin("https://steward.example.com"),
      "https://steward.example.com",
    );
  });
});

describe("requestPublicOrigin", () => {
  it("uses the browser host instead of the bind address", () => {
    assert.equal(
      requestPublicOrigin(
        request("https://0.0.0.0:3000/api/invites", { host: "localhost:3000" }),
      ),
      "http://localhost:3000",
    );
  });

  it("uses the forwarded public host", () => {
    assert.equal(
      requestPublicOrigin(
        request("http://0.0.0.0:3000/api/invites", {
          host: "0.0.0.0:3000",
          "x-forwarded-host": "app.example.com",
          "x-forwarded-proto": "https",
        }),
      ),
      "https://app.example.com",
    );
  });

  it("prefers NEXT_PUBLIC_APP_URL", () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://steward.example.com/";
    try {
      assert.equal(
        requestPublicOrigin(request("https://0.0.0.0:3000/api/invites")),
        "https://steward.example.com",
      );
    } finally {
      delete process.env.NEXT_PUBLIC_APP_URL;
    }
  });
});
