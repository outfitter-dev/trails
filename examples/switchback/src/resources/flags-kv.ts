import type { Kv } from '@ontrails/kv';

import { flagSchema } from '../model.js';
import type { Flag } from '../model.js';
import type { FlagStore } from './flags.js';

const PREFIX = 'flag:';

const toKey = (flagKey: string): string => `${PREFIX}${flagKey}`;

/** One stored entry, in the shape `cf kv keys bulk-put` takes. */
export interface FlagKvEntry {
  readonly key: string;
  readonly value: string;
}

/** The KV entries for a set of flags: one key for each flag. */
export const deriveFlagKvEntries = (flags: readonly Flag[]): FlagKvEntry[] =>
  flags.map((flag) => ({ key: toKey(flag.key), value: JSON.stringify(flag) }));

/**
 * KV-backed store with one key for each flag, so an evaluation reads only the
 * flag it needs. Nothing is cached here: every access reads the namespace.
 */
export const createKvFlagStore = (kv: Kv): FlagStore => {
  const read = async (key: string): Promise<Flag | undefined> => {
    const raw = await kv.get(key);
    return raw === null ? undefined : flagSchema.parse(JSON.parse(raw));
  };
  const listKeys = async (): Promise<string[]> => {
    const keys: string[] = [];
    let page = await kv.list({ prefix: PREFIX });
    keys.push(...page.keys);
    while (!page.complete) {
      page = await kv.list({ cursor: page.cursor, prefix: PREFIX });
      keys.push(...page.keys);
    }
    return keys;
  };
  return {
    get: (key) => read(toKey(key)),
    list: async () => {
      const keys = await listKeys();
      const flags = await Promise.all(keys.map(read));
      return flags
        .filter((flag) => flag !== undefined)
        .toSorted((a, b) => a.key.localeCompare(b.key));
    },
    put: (flag) => kv.put(toKey(flag.key), JSON.stringify(flag)),
  };
};
