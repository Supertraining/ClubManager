import router from './src/dependencies/index.js';
import { Server } from './src/app.js';
import { port } from './src/config/config.js';

async function main() {

  process.env.TZ = 'America/Argentina/Buenos_Aires';

  await new Server(port, router).start();
}

main().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
