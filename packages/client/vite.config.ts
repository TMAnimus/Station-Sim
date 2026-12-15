import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

// Ports come from the shared config.json. The server validates the whole
// file; here we only need two numbers.
const configPath = process.env.STATION_SIM_CONFIG ?? new URL('../../config.json', import.meta.url);
const config = JSON.parse(readFileSync(configPath, 'utf8'));
const clientPort = Number(config?.client?.port ?? 5173);
const serverPort = Number(config?.server?.port ?? 8787);

export default defineConfig({
  server: {
    host: '127.0.0.1',
    port: clientPort,
    strictPort: true,
    proxy: {
      '/ws': { target: `ws://127.0.0.1:${serverPort}`, ws: true },
    },
  },
});
