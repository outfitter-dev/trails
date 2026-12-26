/**
 * Installs the published Trails CLI from npm with an empty cache, creates an
 * app with it, and runs that app. Run it after a release is on npm.
 */

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { probeGeneratedApp, trailsVersion } from './generated-app-probe.js';
import type { GeneratedAppProbeEvidence } from './generated-app-probe.js';
import { runCapture } from './run-capture.js';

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
    const tempRoot = await mkdtemp(join(tmpdir(), 'trails-published-app-'));
    const cliRoot = join(tempRoot, 'cli');
    const env = { BUN_INSTALL_CACHE_DIR: join(tempRoot, 'cache') };
    let succeeded = false;

    try {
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

      succeeded = true;
      return {
        ...evidence,
        check: 'published-app',
        message: `Published app smoke passed for @ontrails/* ${version} from npm.`,
        passed: true,
      };
    } finally {
      if (succeeded) {
        await rm(tempRoot, { force: true, recursive: true });
      } else {
        console.error(
          `Published app temp root kept for inspection: ${tempRoot}`
        );
      }
    }
  };
