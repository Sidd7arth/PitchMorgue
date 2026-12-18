import { createHash } from 'node:crypto';
import { del, get, put } from '@vercel/blob';
import { generateClientTokenFromReadWriteToken } from '@vercel/blob/client';
import { MAX_UPLOAD_BYTES } from './config.ts';
import { HttpError, missing } from './http.ts';

export const checksum = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
export interface Documents {
  authorize(key: string, size: number, expires: number): Promise<string>;
  save(key: string, bytes: Uint8Array): Promise<void>;
  open(key: string, size: number): Promise<ReadableStream<Uint8Array>>;
  remove(key: string): Promise<void>;
}

export function privateDocuments(token = process.env.BLOB_READ_WRITE_TOKEN): Documents {
  if (!token) throw new Error('Missing private storage configuration');
  const access = 'private';
  return {
    authorize: (pathname, maximumSizeInBytes, validUntil) => generateClientTokenFromReadWriteToken({
      token, pathname, maximumSizeInBytes, validUntil, allowedContentTypes: ['application/pdf'],
      addRandomSuffix: false, allowOverwrite: false, cacheControlMaxAge: 60,
    }),
    async save(key, bytes) {
      await put(key, Buffer.from(bytes), {
        token, access, contentType: 'application/pdf', allowOverwrite: false, addRandomSuffix: false,
      });
    },
    async open(key, size) {
      const result = await get(key, { token, access, useCache: false });
      if (!result || result.statusCode !== 200) throw missing();
      const { blob, stream } = result;
      if (blob.pathname !== key || blob.contentType !== 'application/pdf' ||
          blob.size !== size || size <= 0 || size > MAX_UPLOAD_BYTES) {
        await stream.cancel();
        throw new HttpError(422, 'The uploaded file does not match the authorized PDF.');
      }
      return stream;
    },
    async remove(key) { await del(key, { token }); },
  };
}

export async function documentBytes(storage: Documents, key: string, size: number) {
  if (size <= 0 || size > MAX_UPLOAD_BYTES) throw new HttpError(413, 'Invalid PDF size.');
  const reader = (await storage.open(key, size)).getReader();
  const bytes = Buffer.alloc(size);
  let offset = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (offset + value.length > size) throw new HttpError(413, 'Invalid PDF size.');
      bytes.set(value, offset);
      offset += value.length;
    }
  } finally {
    await reader.cancel();
  }
  if (offset !== size) throw new HttpError(422, 'Incomplete PDF upload.');
  return bytes;
}
