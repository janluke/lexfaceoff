import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';

// HTTPS con certificato locale: il microfono nel browser del telefono
// funziona solo in un contesto sicuro.
export default defineConfig({
  plugins: [basicSsl()],
  server: { host: true, port: 5173 },
  preview: { host: true, port: 5173 },
  worker: { format: 'es' },
});
