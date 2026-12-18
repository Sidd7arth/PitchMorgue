import type { IncomingMessage, ServerResponse } from 'node:http';
import { connect, Postgres } from '../src/database.ts';
import { privateDocuments } from '../src/documents.ts';
import { createHandler } from '../src/handler.ts';

let serve: ReturnType<typeof createHandler> | undefined;

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  if (!serve) {
    const env = process.env;
    if (env.NODE_ENV !== 'production' || env.AGENT_MOCK !== '0' || env.AGENT_DEMO !== '0' ||
        env.PITCHMORGUE_SECURE_COOKIES !== '1' || env.LLM_FALLBACK || env.LLM_PROVIDER !== 'groq' ||
        env.LLM_MODEL !== 'openai/gpt-oss-120b' || !env.GROQ_API_KEY ||
        !env.DATABASE_URL || !env.BLOB_READ_WRITE_TOKEN) {
      res.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ error: 'Service configuration incomplete.' }));
      return;
    }
    const db = new Postgres(connect(env.DATABASE_URL), privateDocuments());
    serve = createHandler(db, { secureCookies: true, dataDir: '' });
  }
  await serve(req, res);
}
