import { createServer } from 'node:http';
import type { ServerResponse } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHandler } from './handler.ts';
import { openStore } from './store.ts';
import { empty, missing } from './http.ts';
import type { RouteContext } from './http.ts';

const publicDir = fileURLToPath(new URL('../public/', import.meta.url));
const vendorDir = fileURLToPath(new URL('../node_modules/pdfjs-dist/', import.meta.url));
const mime: Readonly<Record<string, string | undefined>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.wasm': 'application/wasm',
};

async function staticFile(res: ServerResponse, root: string, file: string) {
  const location = resolve(root, file);
  const info = await stat(location).catch(() => null);
  if (!info?.isFile()) throw missing();
  res.writeHead(200, {
    'Content-Type': mime[extname(file)] || 'application/octet-stream',
    'Content-Length': info.size,
  });
  const stream = createReadStream(location);
  stream.on('error', (error) => res.destroy(error));
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}

async function assets({ req, res, url }: RouteContext) {
  if (req.method !== 'GET') throw missing();
  if (url.pathname === '/favicon.ico') return empty(res);
  if (url.pathname === '/' || /^\/decks\/[A-Za-z0-9_-]{32}$/.test(url.pathname)) {
    return staticFile(res, publicDir, 'index.html');
  }
  if (/^\/r\/[A-Za-z0-9_-]{32}$/.test(url.pathname)) return staticFile(res, publicDir, 'reader.html');
  const asset = /^\/assets\/([a-z-]+\.(?:js|css))$/.exec(url.pathname)?.[1];
  if (asset) return staticFile(res, publicDir, asset);
  const vendor = /^\/pdfjs\/(build\/pdf(?:\.worker)?\.mjs|(?:cmaps|standard_fonts|wasm)\/[A-Za-z0-9_.-]+)$/
    .exec(url.pathname)?.[1];
  if (vendor && !vendor.endsWith('/..')) return staticFile(res, vendorDir, vendor);
  throw missing();
}

export function createApp(config: RouteContext['config']) {
  const db = openStore(config.dataDir);
  const server = createServer({ requestTimeout: 30000 }, createHandler(db, config, assets));
  server.on('close', () => db.close());
  return server;
}
