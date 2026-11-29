import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Dev server on :5173, proxying /api to the Phase 1 Express backend on :5000,
// so the frontend works with no CORS setup during development.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:5000',
    },
  },
});
