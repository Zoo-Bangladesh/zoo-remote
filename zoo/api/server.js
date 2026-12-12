import { loadConfig } from './lib/config.js';
import { createApp } from './lib/app.js';

const config = loadConfig(process.env);
const app = createApp(config);

app.server.listen(config.port, config.host, () => {
  console.log(`Zoo Remote API listening on ${config.host}:${config.port}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => app.close().then(() => process.exit(0)));
}
