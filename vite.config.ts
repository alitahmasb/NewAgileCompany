import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

function disableViteClientWebsocket(): Plugin {
  return {
    name: 'disable-vite-client-websocket',
    apply: 'serve',
    transform(code, id) {
      if (id.endsWith('vite/dist/client/client.mjs')) {
        return code
          .replace(
            'transport.connect(createHMRHandler(handleMessage));',
            '/* WebSocket HMR disabled */'
          )
          .replace('wsTransport.send(data);', '/* WebSocket send disabled */');
      }
      return null;
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), disableViteClientWebsocket()],
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: true,
    hmr: false,
    ws: false,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
