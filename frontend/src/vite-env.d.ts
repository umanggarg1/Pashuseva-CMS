/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

// Phase 36E: set in vite.config.ts `define` (System Information tab).
declare const __APP_COMMIT__: string | null;
declare const __APP_BUILD_TIME__: string;
