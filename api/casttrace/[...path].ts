import type { VercelRequest, VercelResponse } from "@vercel/node";

const API_BASE = process.env.CASTTRACE_API_URL ?? "https://api.casttrace.io";

function allowedPath(parts: string[]) {
  if (parts.length === 1 && parts[0] === "search") return true;
  return parts[0] === "podcasts" &&
    parts.length >= 1 && parts.length <= 5 &&
    parts.every((part) => part.length > 0 && part !== "." && part !== "..") &&
    (parts.length <= 2 || parts[2] === "episodes") &&
    (parts.length < 5 || parts[4] === "transcript");
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const incoming = new URL(req.url ?? "/", "http://localhost");
  const pathFromUrl = incoming.pathname
    .replace(/^\/api\/casttrace(?:\/|$)/, "")
    .split("/")
    .filter(Boolean);
  const rewrittenPath = incoming.searchParams.get("path");
  let parts: string[];
  try {
    parts = rewrittenPath
      ? rewrittenPath.split("/").filter(Boolean)
      : pathFromUrl.map(decodeURIComponent);
  } catch {
    return res.status(404).json({ error: { code: "not_found", message: "Unknown API path." } });
  }
  const submission = parts.length === 1 && ["feedback", "podcast-requests"].includes(parts[0]);
  if (!submission && !allowedPath(parts)) {
    return res.status(404).json({ error: { code: "not_found", message: "Unknown API path." } });
  }

  const methods = submission ? ["POST"] : ["GET", "HEAD"];
  if (!methods.includes(req.method ?? "")) {
    res.setHeader("Allow", methods.join(", "));
    return res.status(405).json({ error: { code: "method_not_allowed", message: "Unsupported request method." } });
  }

  const apiKey = process.env.CASTTRACE_API_KEY;
  if (!apiKey) {
    return res.status(503).json({ error: { code: "server_not_configured", message: "The CastTrace API key is not configured." } });
  }

  const upstreamUrl = new URL(`/v1/${parts.map(encodeURIComponent).join("/")}`, API_BASE);
  incoming.searchParams.forEach((value, key) => {
    if (key !== "path") upstreamUrl.searchParams.append(key, value);
  });
  const headers: Record<string, string> = { Authorization: `Bearer ${apiKey}` };
  let body: string | undefined;
  const etag = req.headers["if-none-match"];
  if (typeof etag === "string") headers["If-None-Match"] = etag;

  if (submission) {
    if (req.headers["content-type"]?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return res.status(415).json({ error: { code: "unsupported_media_type", message: "Send JSON." } });
    }
    const maxBytes = 16 * 1024;
    if (Number(req.headers["content-length"]) > maxBytes) {
      return res.status(413).json({ error: { code: "body_too_large", message: "Submission exceeds 16 KB." } });
    }
    try {
      const value = req.body;
      if (!value || typeof value !== "object" || Array.isArray(value) || Buffer.isBuffer(value)) throw new Error();
      body = JSON.stringify(value);
    } catch {
      return res.status(400).json({ error: { code: "bad_body", message: "Send one JSON object." } });
    }
    if (Buffer.byteLength(body) > maxBytes) {
      return res.status(413).json({ error: { code: "body_too_large", message: "Submission exceeds 16 KB." } });
    }
    headers["Content-Type"] = "application/json";
    const forwarded = req.headers["x-forwarded-for"];
    const visitor = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(",")[0].trim();
    if (visitor) headers["X-CastTrace-User-IP"] = visitor;
  }

  try {
    const upstream = await fetch(upstreamUrl, { method: req.method, headers, body });
    res.status(upstream.status);
    for (const name of ["content-type", "etag", "cache-control", "retry-after"]) {
      const value = upstream.headers.get(name);
      if (value) res.setHeader(name, value);
    }
    if (req.method === "HEAD" || upstream.status === 304 || !upstream.body) return res.end();
    return res.send(Buffer.from(await upstream.arrayBuffer()));
  } catch {
    return res.status(502).json({ error: { code: "upstream_unavailable", message: "CastTrace could not be reached. Try again." } });
  }
}
