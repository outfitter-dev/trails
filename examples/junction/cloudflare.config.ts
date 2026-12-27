import { fromTrailsLock } from '@ontrails/cloudflare/deploy';
import { defineConfig } from 'cf/config';

// Cloudflare finds a Worker by its name, so a deploy replaces any Worker in
// your account that already has this one. The database is named after it too,
// so a new name starts with an empty one. The queue is always `junction-relay`,
// and it can have one consumer, so an account can run one junction.
const name = 'junction';

// This file is yours. Trails wrote it once and never changes it.
// Bindings, triggers and secrets come from trails.lock, so run
// `trails compile` after you change them in the app.
export default defineConfig(({ mode }) => ({
  worker: {
    ...fromTrailsLock({ name, profile: mode }),
    compatibilityDate: '2026-12-04',
    // `nodejs_compat` fills `process.env` from secrets, and gives `verify.ts`
    // its HMAC functions. `global_fetch_strictly_public` lets a delivery reach
    // another Worker on the same Cloudflare zone.
    compatibilityFlags: ['nodejs_compat', 'global_fetch_strictly_public'],
    entrypoint: './src/worker.ts',
    name: mode === undefined ? name : `${name}-${mode}`,
  },
}));
