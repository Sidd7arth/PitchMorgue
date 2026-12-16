import type { IncomingMessage, ServerResponse } from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import type { AppConfig } from './config.ts';

export interface RouteContext {
  req: IncomingMessage;
  res: ServerResponse;
  url: URL;
  db: DatabaseSync;
  config: Pick<AppConfig, 'dataDir' | 'secureCookies'>;
  path: string[];
}

export class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const missing = () => new HttpError(404, 'This resource is unavailable.');

export function json<T>(res: ServerResponse, value: T, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(value));
}

export function empty(res: ServerResponse, status = 204) {
  res.writeHead(status);
  res.end();
}

export async function readBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  const claimed = Number(req.headers['content-length']);
  if (claimed > limit) {
    req.resume();
    throw new HttpError(413, 'The request exceeds the size limit.');
  }
  const chunks: Buffer[] = [];
  let length = 0;
  const stream: AsyncIterable<Buffer> = req.iterator({ destroyOnReturn: false });
  for await (const chunk of stream) {
    length += chunk.length;
    if (length > limit) {
      req.resume();
      throw new HttpError(413, 'The request exceeds the size limit.');
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, length);
}

export async function readJson(req: IncomingMessage, limit = 16384): Promise<Record<string, unknown>> {
  if (req.headers['content-type']?.split(';')[0]?.trim() !== 'application/json') {
    throw new HttpError(415, 'Expected a JSON request.');
  }
  const body = await readBody(req, limit);
  let value: unknown;
  try {
    value = JSON.parse(body.toString('utf8'));
  } catch {
    throw new HttpError(400, 'The request contains invalid JSON.');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpError(400, 'Expected a JSON object.');
  }
  return value as Record<string, unknown>;
}
