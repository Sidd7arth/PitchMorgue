import type { IncomingMessage, ServerResponse } from 'node:http';
import { isPostgres } from './database.ts';
import type { Postgres, Database } from './database.ts';
import { digest } from './owner.ts';
import { decksRoute } from './decks.ts';
import { linksRoute } from './links.ts';
import { readerRoute } from './reader-access.ts';
import { readingsRoute } from './telemetry.ts';
import { reportRoute } from './reports.ts';
import { agentRoute } from './agent/routes.ts';
import { HttpError, json, missing } from './http.ts';
import type { RouteContext } from './http.ts';

async function route(context: RouteContext) {
  const { path } = context;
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

  throw missing();
}

async function protect(req: IncomingMessage, url: URL, db: Postgres) {
  if (!url.pathname.startsWith('/api/') || /[^A-Za-z0-9_/-]/.test(url.pathname)) throw missing();
  if ((req.method !== 'GET' || url.pathname === '/api/decks') &&
      (['cross-site', 'same-site'].includes(req.headers['sec-fetch-site'] ?? '') ||
      (req.headers.origin && req.headers.origin !== 'https://' + req.headers.host))) {
    throw new HttpError(403, 'Use the original site to submit changes.');
  }
  const ip = req.headers['x-vercel-forwarded-for'] ?? req.headers['x-real-ip'] ?? req.socket.remoteAddress;
  const ai = /\/(analyze|reconsider)$/.test(url.pathname);
  const upload = req.method === 'POST' && /^\/api\/decks(\/uploads)?$/.test(url.pathname);
  const kind = ai ? 'model' : upload ? 'upload' : 'general';
  const now = Date.now();
  const bucket = digest(kind + ':' + String(ip));
  const limit = ai ? 6 : upload ? 12 : 180;
  const result = await db.prepare(`
    INSERT INTO rate_limits VALUES (?, 1, ?)
    ON CONFLICT (bucket) DO UPDATE SET
      hits = CASE WHEN rate_limits.expires_at <= ? THEN 1 ELSE rate_limits.hits + 1 END,
      expires_at = CASE WHEN rate_limits.expires_at <= ? THEN excluded.expires_at ELSE rate_limits.expires_at END
    RETURNING hits
  `).get(bucket, now + 60_000, now, now);
  if (Number(result?.hits) > limit) throw new HttpError(429, 'Too many requests. Try again in a minute.');
  if (Math.random() < 0.02) await db.prepare('DELETE FROM rate_limits WHERE expires_at < ?').run(now);
}

export function createHandler(db: Database, config: RouteContext['config'],
  assets?: (context: RouteContext) => Promise<void>) {
  return async (req: IncomingMessage, res: ServerResponse) => {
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
      if (isPostgres(db)) {
        if (url.pathname === '/api/handler') {
          const target = url.searchParams.get('__path');
          if (!target || !/^[a-zA-Z0-9_/-]+$/.test(target)) throw missing();
          url.pathname = '/api/' + target;
          url.searchParams.delete('__path');
        }
        await protect(req, url, db);
      }
      const context = { req, res, url, db, config, path: url.pathname.split('/').slice(1) };
      if (context.path[0] === 'api') await route(context);
      else if (assets) await assets(context);
      else throw missing();
    } catch (error) {
      if (res.destroyed) return;
      if (res.headersSent) return res.destroy(error instanceof Error ? error : undefined);
      if (error instanceof HttpError) return json(res, { error: error.message }, error.status);
      console.error('Request processing failed');
      json(res, { error: 'Something went wrong. Try again.' }, 500);
    }
  };
}
