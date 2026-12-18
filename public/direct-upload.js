import { put } from '@vercel/blob/client';

/** @param {File} file @param {{key:string, token:string}} ticket */
export async function sendPdf(file, ticket) {
  await put(ticket.key, file, {
    access: 'private', token: ticket.token, contentType: 'application/pdf',
  });
}
