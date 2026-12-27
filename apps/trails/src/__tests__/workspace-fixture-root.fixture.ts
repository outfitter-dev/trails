import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Parent directory for fixtures that must live inside this workspace, because
 * they import `@ontrails/*` and `zod` through its `node_modules`.
 *
 * Test files run beside each other, and some of them read the whole
 * repository. Each of those readers skips one of these two directory names, so
 * a fixture that appears or goes away does not disturb them: the source
 * fingerprint, app loading and the lock round-trip copy skip `.trails-tmp`, and
 * workspace discovery skips `.cache`.
 */
export const workspaceFixtureRoot = resolve(
  import.meta.dir,
  '../..',
  '.trails-tmp',
  '.cache',
  'tests'
);

mkdirSync(workspaceFixtureRoot, { recursive: true });
