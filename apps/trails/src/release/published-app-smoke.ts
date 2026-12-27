/**
 * Installs the published Trails CLI from npm with an empty cache, creates an
 * app with it, and runs that app. Run it after a release is on npm.
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { probeGeneratedApp, trailsVersion } from './generated-app-probe.js';
import type { GeneratedAppProbeEvidence } from './generated-app-probe.js';
import { runCapture } from './run-capture.js';
import { withTempDirectory } from './temp-directory.js';

/** Summary of a passing published app check. */
export interface PublishedAppSmokeResult extends GeneratedAppProbeEvidence {
  readonly check: 'published-app';
  readonly message: string;
  readonly passed: true;
}

/**
 * Install this checkout's Trails version from npm, create an app with it, and
 * run the app. Throws when a step fails, and keeps the temporary directory for
 * inspection.
 */
export const runPublishedAppSmoke =
  async (): Promise<PublishedAppSmokeResult> => {
    const version = await trailsVersion(resolve(process.cwd()));
    return await withTempDirectory(
      'trails-published-app-',
      async (tempRoot) => {
        const cliRoot = join(tempRoot, 'cli');
        const env = { BUN_INSTALL_CACHE_DIR: join(tempRoot, 'cache') };

        await mkdir(cliRoot, { recursive: true });
        await writeFile(
          join(cliRoot, 'package.json'),
          `${JSON.stringify({ dependencies: { '@ontrails/trails': version }, private: true })}\n`
        );
        await runCapture(['bun', 'install'], cliRoot, env);
        const evidence = await probeGeneratedApp({
          env,
          parentDir: join(tempRoot, 'projects'),
          trailsBin: join(cliRoot, 'node_modules/.bin/trails'),
          version,
        });

        return {
          ...evidence,
          check: 'published-app',
          message: `Published app smoke passed for @ontrails/* ${version} from npm.`,
          passed: true,
        };
      },
      { keepOnFailure: 'Published app' }
    );
  };
