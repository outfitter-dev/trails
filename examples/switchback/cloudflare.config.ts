import { fromTrailsLock } from '@ontrails/cloudflare/deploy';
import { defineConfig } from 'cf/config';

// Cloudflare finds a Worker by its name, so a deploy replaces any Worker in
// your account that already has this one.
const name = 'switchback';

// This file is yours. Trails wrote it once and never changes it.
// Bindings, triggers and secrets come from trails.lock, so run
// `trails compile` after you change them in the app.
export default defineConfig(({ mode }) => ({
  worker: {
    ...fromTrailsLock({ profile: mode }),
    compatibilityDate: '2026-12-04',
    entrypoint: './src/worker.ts',
    name: mode === undefined ? name : `${name}-${mode}`,
  },
}));
