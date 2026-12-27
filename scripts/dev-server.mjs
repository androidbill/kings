// Tiny static server for local development: `node scripts/dev-server.mjs`
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../public/', import.meta.url));
const PORT = Number(process.env.PORT) || 4173;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.mp3': 'audio/mpeg', '.woff2': 'font/woff2',
};

const MOCK = !!process.env.MOCK_DB || process.argv.includes('--mock');
const mock = MOCK ? await import('./mock-db.mjs') : null;

createServer(async (req, res) => {
  if (mock?.handle(req, res)) return;
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
  const file = join(ROOT, path.endsWith(sep) ? `${path}index.html` : path);
  if (!file.startsWith(ROOT)) { res.writeHead(403).end(); return; }
  try {
    let body = await readFile(file);
    if (MOCK && file.endsWith('online.js')) {
      body = String(body).replace(/https:\/\/www\.gstatic\.com\/firebasejs\/[\d.]+\/firebase-(app|database)\.js/g, '/__mock/$1.js');
    }
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(body);
  } catch {
    res.writeHead(404).end('Not found');
  }
}).listen(PORT, () => console.log(`Kings dev server on http://localhost:${PORT}`));
