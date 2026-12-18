import { isPostgres } from '../../database.ts';
import { BlockList, isIP } from 'node:net';
import { HttpError, json, missing, readJson } from '../../http.ts';
import type { RouteContext } from '../../http.ts';
import { currentOwner } from '../../owner.ts';
import { transaction } from '../../store.ts';

const unclaimedOwner = 'agent-demo-unclaimed-v1';
const loopback = new BlockList();
loopback.addSubnet('127.0.0.0', 8);
loopback.addAddress('::1', 'ipv6');

function isLoopback(address: string | undefined): boolean {
  if (!address) return false;
  const family = isIP(address);
  return family !== 0 && loopback.check(address, family === 6 ? 'ipv6' : 'ipv4');
}

function isLocalHost(host: string | undefined): boolean {
  // Accept only a hostname or IP literal with an optional port, never a URL.
  const match = /^(localhost|[\d.]+|\[[\da-f:.]+\])(?::(\d{1,5}))?$/i.exec(host ?? '');
  if (!match?.[1] || (match[2] && (Number(match[2]) === 0 || Number(match[2]) > 65535))) return false;
  const name = match[1].toLowerCase();
  if (name.startsWith('[')) return name.includes(':') && isLoopback(name.slice(1, -1));
  return name === 'localhost' || isLoopback(name);
}

export async function claimDemo({ req, res, db, url, config }: RouteContext): Promise<void> {
  if (isPostgres(db) || process.env.NODE_ENV !== 'development' || process.env.AGENT_DEMO !== '1' ||
      req.method !== 'POST' || url.pathname !== '/api/agent/demo/claim' ||
      !isLoopback(req.socket.remoteAddress) || !isLocalHost(req.headers.host)) {
    throw missing();
  }

  const body = await readJson(req);
  if (url.search || Object.keys(body).length !== 0) {
    throw new HttpError(400, 'A demo claim requires an empty JSON object and no query parameters.');
  }

  const deckId = transaction(db, () => {
    // Refuse an ambiguous seed before issuing a workspace cookie.
    const candidates = db.prepare('SELECT id FROM decks WHERE owner = ? LIMIT 2').all(unclaimedOwner);
    const id = candidates[0]?.id;
    if (candidates.length !== 1 || typeof id !== 'string') throw missing();

    const owner = currentOwner(req, res, { create: true, secure: config.secureCookies });
    const result = db.prepare('UPDATE decks SET owner = ? WHERE id = ? AND owner = ?')
      .run(owner, id, unclaimedOwner);
    if (result.changes !== 1) throw missing();
    return id;
  });
  json(res, { deckId });
}
