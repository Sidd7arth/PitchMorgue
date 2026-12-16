import { fileURLToPath } from 'node:url';
import { configFromEnvironment } from './src/config.ts';
import { createApp } from './src/app.ts';

const config = configFromEnvironment();
const app = createApp(config);
app.listen(config.port, config.host, () => {
  const address = app.address();
  if (!address || typeof address === 'string') return;
  const host = address.address.includes(':') ? '[' + address.address + ']' : address.address;
  console.log('PitchMorgue is listening at http://' + host + ':' + address.port);
});

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.once('SIGINT', () => app.close());
  process.once('SIGTERM', () => app.close());
}
