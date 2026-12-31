import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Phase 36E: shown on Developer → System Information. Vercel sets
  // VERCEL_GIT_COMMIT_SHA during its build; locally it is "Unknown".
  define: {
    __APP_COMMIT__: JSON.stringify(process.env.VERCEL_GIT_COMMIT_SHA || null),
    __APP_BUILD_TIME__: JSON.stringify(new Date().toISOString()),
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 5173,
  },
});
