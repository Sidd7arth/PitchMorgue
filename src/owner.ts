import { createHash, randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { HttpError } from './http.ts';

export const secret = () => randomBytes(24).toString('base64url');
export const validSecret = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{32}$/.test(value);
export const digest = (value: string) => createHash('sha256').update(value).digest('hex');

const cookieName = 'pitchmorgue_owner';

export function currentOwner(
  req: IncomingMessage,
  res: ServerResponse,
  { create = false, secure = false } = {},
) {
  const prefix = cookieName + '=';
  const cookie = req.headers.cookie?.split(';').map((part) => part.trim())
    .find((part) => part.startsWith(prefix))?.slice(prefix.length);
  if (validSecret(cookie)) return digest(cookie);
  if (!create) throw new HttpError(401, 'Open your deck library to start a workspace.');

  const token = secret();
  const flags = '; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000';
  res.setHeader('Set-Cookie', prefix + token + flags + (secure ? '; Secure' : ''));
  return digest(token);
}
