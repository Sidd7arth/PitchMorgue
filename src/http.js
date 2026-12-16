export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const missing = () => new HttpError(404, 'This resource is unavailable.');

export function json(res, value, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(value));
}

export function empty(res, status = 204) {
  res.writeHead(status);
  res.end();
}

export async function readBody(req, limit) {
  const claimed = Number(req.headers['content-length']);
  if (claimed > limit) {
    req.resume();
    throw new HttpError(413, 'The request exceeds the size limit.');
  }
  const chunks = [];
  let length = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > limit) {
      req.resume();
      throw new HttpError(413, 'The request exceeds the size limit.');
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, length);
}

export async function readJson(req, limit = 16384) {
  if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
    throw new HttpError(415, 'Expected a JSON request.');
  }
  const body = await readBody(req, limit);
  let value;
  try {
    value = JSON.parse(body.toString('utf8'));
  } catch {
    throw new HttpError(400, 'The request contains invalid JSON.');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpError(400, 'Expected a JSON object.');
  }
  return value;
}
