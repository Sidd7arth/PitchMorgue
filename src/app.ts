import { createServer } from 'node:http';
import type { ServerResponse } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decksRoute } from './decks.ts';
import { linksRoute } from './links.ts';
import { readerRoute } from './reader-access.ts';
import { readingsRoute } from './telemetry.ts';
import { reportRoute } from './reports.ts';
import { agentRoute } from './agent/routes.ts';
import { openStore } from './store.ts';
import { empty, HttpError, json, missing } from './http.ts';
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

async function route(context: RouteContext) {
  const { req, res, url, path } = context;
  if (path[0] === 'api') {
    context.path = path.slice(1);
    if (path[1] === 'agent') return agentRoute(context);
    if (path[1] === 'decks') {
      if (path[3] === 'links') return linksRoute(context);
      if (path[3] === 'report') return reportRoute(context);
      return decksRoute(context);
    }
    if (path[1] === 'read') {
      if (path[3] === 'sessions') return readingsRoute(context);
      return readerRoute(context);
    }
    throw missing();
  }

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
  const server = createServer({ requestTimeout: 30000 }, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', [
      "default-src 'none'", "script-src 'self' 'wasm-unsafe-eval'", "style-src 'self'",
      "connect-src 'self'", "worker-src 'self'", "img-src 'self' blob: data:", "font-src 'self' blob: data:",
      "base-uri 'none'", "frame-ancestors 'none'", "form-action 'self'",
    ].join('; '));
    try {
      if (req.headers['sec-fetch-site'] === 'cross-site' && req.method !== 'GET') {
        throw new HttpError(403, 'Open PitchMorgue directly to send this request.');
      }
      if (!req.url) throw missing();
      const url = new URL(req.url, 'http://localhost');
      const path = url.pathname.split('/').slice(1);
      await route({ req, res, url, db, config, path });
    } catch (error) {
      if (res.destroyed) return;
      if (res.headersSent) return res.destroy(error instanceof Error ? error : undefined);
      if (error instanceof HttpError) return json(res, { error: error.message }, error.status);
      console.error(error);
      json(res, { error: 'Something went wrong. Try again.' }, 500);
    }
  });
  server.on('close', () => db.close());
  return server;
}
