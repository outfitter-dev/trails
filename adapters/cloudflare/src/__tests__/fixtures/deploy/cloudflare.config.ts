import { defineConfig } from 'cf/config';
import { fromTrailsLock } from '@ontrails/cloudflare/deploy';

export default defineConfig(({ mode }) => ({
  worker: {
    ...fromTrailsLock({
      path: new URL('trails.lock', import.meta.url),
      profile: mode,
    }),
    compatibilityDate: '2026-12-04',
    entrypoint: './worker.ts',
    name: `trails-config-${mode ?? 'default'}`,
    workersDev: false,
  },
}));
