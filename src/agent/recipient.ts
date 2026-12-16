import { HttpError } from '../http.ts';
import type { Recipient } from './contracts.ts';

function optionalText(value: unknown, field: string): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw new HttpError(400, field + ' must be text.');
  const text = value.trim();
  if (text.length > 100) throw new HttpError(400, field + ' must be at most 100 characters.');
  return text || null;
}

export function parseRecipient(body: Record<string, unknown>): Recipient {
  return {
    recipientName: optionalText(body.recipientName, 'Recipient name'),
    recipientFirm: optionalText(body.recipientFirm, 'Recipient firm'),
  };
}

export function readRecipient(row: Record<string, unknown>): Recipient {
  const { recipientName, recipientFirm } = row;
  if ((recipientName !== null && typeof recipientName !== 'string') ||
      (recipientFirm !== null && typeof recipientFirm !== 'string')) {
    throw new Error('Unexpected recipient data in share link');
  }
  return { recipientName, recipientFirm };
}
