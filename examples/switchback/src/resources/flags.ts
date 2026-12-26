import { Result, resource } from '@ontrails/core';
import type { Resource } from '@ontrails/core';
import { z } from 'zod';

import { fixtureFlags } from '../fixtures.js';
import { flagSchema } from '../model.js';
import type { Flag } from '../model.js';

/**
 * Flag definition source. Deliberately not a database: the local store is a
 * JSON file (`switchback.flags.json`) reloaded on every read, so external
 * edits to the file are picked up by the next evaluation. On Cloudflare the
 * same contract reads Workers KV (`flags-kv.ts`).
 */
export interface FlagStore {
  /** All flag definitions, including archived ones. */
  list(): Promise<readonly Flag[]>;
  /** One flag by key, or undefined when no definition exists. */
  get(key: string): Promise<Flag | undefined>;
  /** Insert or replace a flag definition by key. */
  put(flag: Flag): Promise<void>;
}

const flagFileSchema = z.array(flagSchema);

const sortByKey = (flags: readonly Flag[]): Flag[] =>
  [...flags].toSorted((a, b) => a.key.localeCompare(b.key));

/**
 * File-backed store: reads the JSON file on every access, writes on `put`.
 * It imports Node's file modules on first use, so a Worker can bundle this
 * module, though it has no file system to read.
 */
export const createFileFlagStore = (filePath: string): FlagStore => {
  const load = async (): Promise<Flag[]> => {
    const { readFile } = await import('node:fs/promises');
    let raw: string;
    try {
      raw = await readFile(filePath, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return [];
      }
      throw error;
    }
    return flagFileSchema.parse(JSON.parse(raw));
  };
  const save = async (flags: readonly Flag[]): Promise<void> => {
    const { mkdir, writeFile } = await import('node:fs/promises');
    const { dirname } = await import('node:path');
    await mkdir(dirname(filePath), { recursive: true });
    await writeFile(
      filePath,
      `${JSON.stringify(sortByKey(flags), null, 2)}\n`,
      'utf8'
    );
  };
  return {
    get: async (key) => {
      const flags = await load();
      return flags.find((flag) => flag.key === key);
    },
    list: () => load(),
    put: async (flag) => {
      const existing = await load();
      const flags = existing.filter((entry) => entry.key !== flag.key);
      flags.push(flag);
      await save(flags);
    },
  };
};

/** In-memory store used by the mock factory and isolated tests. */
export const createMemoryFlagStore = (
  seed: readonly Flag[] = fixtureFlags()
): FlagStore => {
  const flags = new Map(
    structuredClone([...seed]).map((flag) => [flag.key, flag])
  );
  return {
    get: (key) => Promise.resolve(flags.get(key)),
    list: () => Promise.resolve(sortByKey([...flags.values()])),
    put: (flag) => {
      flags.set(flag.key, structuredClone(flag));
      return Promise.resolve();
    },
  };
};

/** Default flag definition file, relative to the process working directory. */
export const FLAGS_FILE = 'switchback.flags.json';

const resolveFlagsPath = async (
  cwd: string,
  configured: string | undefined
): Promise<string> => {
  const { isAbsolute, join } = await import('node:path');
  if (configured === undefined) {
    return join(cwd, FLAGS_FILE);
  }
  return isAbsolute(configured) ? configured : join(cwd, configured);
};

const fileFlags = resource<FlagStore>('flags', {
  create: async (resourceCtx) => {
    const cwd = resourceCtx.cwd ?? process.cwd();
    const configured = resourceCtx.env?.['SWITCHBACK_FLAGS_PATH'];
    return Result.ok(
      createFileFlagStore(await resolveFlagsPath(cwd, configured))
    );
  },
  description:
    'Flag definition source, read on every access: a JSON file (switchback.flags.json) locally, Workers KV on Cloudflare. Deliberately not a database.',
  mock: () => createMemoryFlagStore(),
});

/**
 * The `kv` role tells a deploy provider what to put behind this resource where
 * there is no file. See `../cloudflare.ts` for the Workers KV binding.
 */
export const flagsResource: Resource<FlagStore> & { readonly role: 'kv' } = {
  ...fileFlags,
  role: 'kv',
};
