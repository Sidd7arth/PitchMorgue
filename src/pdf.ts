import { PDFDocument } from 'pdf-lib';
import type { IncomingMessage } from 'node:http';
import { MAX_PAGES, MAX_UPLOAD_BYTES } from './config.ts';
import { HttpError, readBody } from './http.ts';

export async function readDeckPdf(req: IncomingMessage) {
  if (req.headers['content-type']?.split(';')[0]?.trim() !== 'application/pdf') {
    throw new HttpError(415, 'Choose a PDF file.');
  }
  const bytes = await readBody(req, MAX_UPLOAD_BYTES);
  return validatePdf(bytes);
}

export async function validatePdf(bytes: Buffer) {
  if (bytes.length > MAX_UPLOAD_BYTES) throw new HttpError(413, 'The request exceeds the size limit.');
  if (bytes.indexOf('%PDF-') < 0 || bytes.indexOf('%PDF-') >= 1024) {
    throw new HttpError(422, 'The file is not a readable PDF.');
  }
  let pages: number;
  try {
    const parsed = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: true });
    pages = parsed.getPageCount();
  } catch {
    throw new HttpError(422, 'Choose a readable PDF without a password.');
  }
  if (pages < 1 || pages > MAX_PAGES) {
    throw new HttpError(422, 'The PDF must contain between 1 and ' + MAX_PAGES + ' slides.');
  }
  return { bytes, pages };
}
