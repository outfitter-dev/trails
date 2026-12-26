import { readFileSync, statSync } from 'node:fs';

import { ValidationError } from '@ontrails/core';

import { findCliSurfaceOpenedOnImport } from './rules/no-top-level-surface.js';

/**
 * Refuse an app module that opens a command line surface when it is imported.
 *
 * A command line surface reads `process.argv` and may exit the process, so
 * another CLI that imports such a module never gets to do its own work. Call
 * this before importing the module to report the cause instead. A missing path or
 * a directory passes, so the import resolves it or reports the problem itself.
 *
 * @param modulePath - Absolute path of the app module.
 * @throws ValidationError naming the file, the line and the fix.
 *
 * @example
 * ```ts
 * import { assertAppModuleOpensNoCli } from '@ontrails/warden';
 *
 * assertAppModuleOpensNoCli('/work/my-app/src/app.ts');
 * ```
 */
export const assertAppModuleOpensNoCli = (modulePath: string): void => {
  if (statSync(modulePath, { throwIfNoEntry: false })?.isFile() !== true) {
    return;
  }
  const line = findCliSurfaceOpenedOnImport(
    readFileSync(modulePath, 'utf8'),
    modulePath
  );
  if (line === null) {
    return;
  }
  throw new ValidationError(
    `"${modulePath}" opens a CLI surface on line ${line} as soon as it is imported, so the app cannot be loaded: its CLI would read this command's arguments as its own. Move the surface(...) call to a separate entry file, such as bin/cli.ts, and keep only the topo export here.`
  );
};
