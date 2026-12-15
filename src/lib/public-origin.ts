type HeaderSource = {
  url: string;
  headers: { get(name: string): string | null };
};

const BIND_HOSTS = new Set(["0.0.0.0", "::", "[::]"]);

function firstHeaderValue(value: string | null): string {
  return value?.split(",")[0]?.trim() ?? "";
}

function isBindHost(hostname: string): boolean {
  return BIND_HOSTS.has(hostname);
}

function hostnameOf(host: string): string {
  if (!host) return "";
  try {
    return new URL(`http://${host}`).hostname;
  } catch {
    return host.split(":")[0] ?? "";
  }
}

/** Turn a listen address such as https://0.0.0.0:3000 into a link a browser can open. */
export function sanitizePublicOrigin(origin: string): string {
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return origin;
  }
  if (!isBindHost(url.hostname)) return url.origin;
  url.hostname = "localhost";
  if (url.protocol === "https:") url.protocol = "http:";
  return url.origin;
}

export function configuredAppOrigin(): string | null {
  const raw = (
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.APP_URL ||
    ""
  ).trim();
  if (!raw) return null;
  const withProto = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  return sanitizePublicOrigin(withProto.replace(/\/$/, ""));
}

function protocolFor(request: HeaderSource, host: string): string {
  const forwarded = firstHeaderValue(request.headers.get("x-forwarded-proto"));
  const hostIsBind = isBindHost(hostnameOf(host));
  if ((forwarded === "http" || forwarded === "https") && !hostIsBind) {
    return forwarded;
  }
  try {
    const url = new URL(request.url);
    const protocol = url.protocol.replace(":", "");
    if (
      (protocol === "http" || protocol === "https") &&
      !isBindHost(url.hostname)
    ) {
      return protocol;
    }
  } catch {
    /* request url is not a usable origin */
  }
  return "http";
}

/**
 * Origin to put in emails and copied invite links.
 * Prefers NEXT_PUBLIC_APP_URL, then the host the browser used,
 * and never the server's 0.0.0.0 bind address.
 */
export function requestPublicOrigin(request: HeaderSource): string {
  const configured = configuredAppOrigin();
  if (configured) return configured;

  const forwardedHost = firstHeaderValue(request.headers.get("x-forwarded-host"));
  const hostHeader = request.headers.get("host")?.trim() ?? "";
  const candidates = [forwardedHost, hostHeader];
  let host = "";
  for (const candidate of candidates) {
    if (!candidate) continue;
    if (!isBindHost(hostnameOf(candidate))) {
      host = candidate;
      break;
    }
    if (!host) host = candidate;
  }

  if (!host) {
    try {
      return sanitizePublicOrigin(new URL(request.url).origin);
    } catch {
      return "http://localhost:3000";
    }
  }

  return sanitizePublicOrigin(`${protocolFor(request, host)}://${host}`);
}
