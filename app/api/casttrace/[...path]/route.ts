import { NextRequest } from "next/server";

const API_BASE = process.env.CASTTRACE_API_URL ?? "https://api.casttrace.io";
const ALLOWED_PATHS = new Set(["podcasts"]);

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> },
) {
  const { path } = await params;
  if (!path.length || path.some((part) => !part || part === "." || part === "..")) {
    return Response.json({ error: { code: "not_found", message: "Unknown API path." } }, { status: 404 });
  }

  // The frontend only needs podcast, episode, and transcript reads.
  const isAllowed = ALLOWED_PATHS.has(path[0]) &&
    path.length <= 5 &&
    path.every((part) => part.length > 0 && part !== "." && part !== "..") &&
    (path.length <= 2 || path[2] === "episodes") &&
    (path.length < 5 || path[4] === "transcript");
  if (!isAllowed) {
    return Response.json({ error: { code: "not_found", message: "Unknown API path." } }, { status: 404 });
  }

  const apiKey = process.env.CASTTRACE_API_KEY;
  if (!apiKey) {
    return Response.json(
      { error: { code: "server_not_configured", message: "The CastTrace API key is not configured." } },
      { status: 503 },
    );
  }

  const upstreamUrl = new URL(`/v1/${path.map(encodeURIComponent).join("/")}`, API_BASE);
  upstreamUrl.search = request.nextUrl.search;
  const headers = new Headers({ Authorization: `Bearer ${apiKey}` });
  const ifNoneMatch = request.headers.get("if-none-match");
  if (ifNoneMatch) headers.set("If-None-Match", ifNoneMatch);

  try {
    const upstream = await fetch(upstreamUrl, { headers, cache: "no-store" });
    const outHeaders = new Headers({
      "Content-Type": upstream.headers.get("Content-Type") ?? "application/json; charset=utf-8",
    });
    for (const name of ["ETag", "Cache-Control"]) {
      const value = upstream.headers.get(name);
      if (value) outHeaders.set(name, value);
    }
    return new Response(upstream.status === 304 ? null : upstream.body, {
      status: upstream.status,
      headers: outHeaders,
    });
  } catch {
    return Response.json(
      { error: { code: "upstream_unavailable", message: "CastTrace could not be reached. Try again." } },
      { status: 502 },
    );
  }
}
