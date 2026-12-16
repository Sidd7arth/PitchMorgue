import { resolve } from 'node:path';

export const MAX_UPLOAD_BYTES = 30 * 1024 * 1024;
export const MAX_PAGES = 150;
export const SESSION_LIFETIME = 24 * 60 * 60 * 1000;

export interface AppConfig {
  host: string;
  port: number;
  dataDir: string;
  secureCookies: boolean;
}

export function configFromEnvironment(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const port = Number(env.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error('PORT must be an integer between 0 and 65535');
  }
  return {
    host: env.HOST || '127.0.0.1',
    port,
    dataDir: resolve(env.PITCHMORGUE_DATA_DIR || 'data'),
    secureCookies: env.PITCHMORGUE_SECURE_COOKIES === '1',
  };
}
