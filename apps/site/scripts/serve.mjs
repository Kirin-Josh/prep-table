// Serves out/ like the web host does (/fr is fr.html): node scripts/serve.mjs [port]
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../out", import.meta.url));
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".txt": "text/plain" };
const port = Number(process.argv[2] ?? 3001);
const isFile = (p) => existsSync(p) && statSync(p).isFile();

createServer((req, res) => {
  const path = join(root, normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)));
  const file = [path, `${path}.html`, join(path, "index.html")].find((p) => p.startsWith(root) && isFile(p));
  res.writeHead(file ? 200 : 404, { "content-type": types[extname(file ?? ".html")] ?? "application/octet-stream" });
  createReadStream(file ?? join(root, "404.html")).pipe(res);
}).listen(port, () => console.log(`http://localhost:${port}`));
