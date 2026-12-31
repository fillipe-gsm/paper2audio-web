import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, resolve, sep } from "node:path";

const root = resolve(process.argv[2] ?? "site");
const port = Number(process.env.PORT ?? 4173);
const host = process.env.HOST ?? "127.0.0.1";

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".m4a": "audio/mp4",
  ".m4b": "audio/mp4",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".pdf": "application/pdf",
};

/**
 * @param {string} pathname
 * @returns {string}
 */
function safePath(pathname) {
  const decoded = decodeURIComponent(pathname);
  const candidate = normalize(join(root, decoded));
  return candidate === root || candidate.startsWith(`${root}${sep}`)
    ? candidate
    : "";
}

/**
 * @param {string} file
 * @returns {Promise<{ data: Buffer, type: string } | null>}
 */
async function readFileIfPresent(file) {
  try {
    const info = await stat(file);
    if (!info.isFile()) return null;
    return {
      data: await readFile(file),
      type: TYPES[extname(file)] ?? "application/octet-stream",
    };
  } catch {
    return null;
  }
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? "/", `http://${request.headers.host}`);
  let pathname = url.pathname;

  if (pathname === "/") pathname = "/index.html";
  if (pathname === "/app" || pathname === "/app/") {
    pathname = "/app/index.html";
  }
  if (pathname.endsWith("/")) pathname += "index.html";

  let file = safePath(pathname);
  if (!file) {
    response.writeHead(403, { "Content-Type": "text/plain" });
    response.end("Forbidden");
    return;
  }

  const found = await readFileIfPresent(file);
  if (!found && pathname.startsWith("/app/")) {
    file = safePath("/app/index.html");
    const fallback = file ? await readFileIfPresent(file) : null;
    if (fallback) {
      response.writeHead(200, {
        "Content-Type": fallback.type,
        "Cache-Control": "no-store",
      });
      response.end(request.method === "HEAD" ? undefined : fallback.data);
      return;
    }
  }

  if (!found) {
    response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("Not found");
    return;
  }

  response.writeHead(200, {
    "Content-Type": found.type,
    "Cache-Control": "no-store",
  });
  response.end(request.method === "HEAD" ? undefined : found.data);
});

server.listen(port, host, () => {
  console.log(`Static server: http://${host}:${port} (root: ${root})`);
});
