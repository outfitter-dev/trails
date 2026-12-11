/* oxlint-disable no-bitwise -- POSIX permissions and open flags are bit masks. */
import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, open, rename, unlink } from 'node:fs/promises';
import { join } from 'node:path';

import { PermitError } from '@ontrails/core';

import { storedCredentialSchema } from './types.js';
import type {
  CredentialKey,
  CredentialsStore,
  StoredCredential,
} from './types.js';

/** Hash the entire tuple to prevent collisions and unsafe path components. */
export const credentialIdentity = (key: CredentialKey): string =>
  createHash('sha256')
    .update(JSON.stringify([key.issuer, key.clientId, key.audience]))
    .digest('hex');

const missing = (error: unknown): boolean =>
  error instanceof Error && 'code' in error && error.code === 'ENOENT';

const assertPrivateDirectory = async (directory: string): Promise<void> => {
  const info = await lstat(directory);
  if (
    !info.isDirectory() ||
    (info.mode & 0o077) !== 0 ||
    (process.getuid && info.uid !== process.getuid())
  ) {
    throw new PermitError(
      'Credential directory must be owned by the current user with mode 0700'
    );
  }
};

/** One atomic file per identity avoids lost writes between concurrent logins. */
const privateDirectory = async (directory: string): Promise<void> => {
  await mkdir(directory, { mode: 0o700, recursive: true });
  await assertPrivateDirectory(directory);
};

export const createFileCredentialsStore = (
  directory: string,
  service: string
): CredentialsStore => {
  const pathFor = (key: CredentialKey): string =>
    join(
      directory,
      `${createHash('sha256')
        .update(service)
        .digest('hex')}-${credentialIdentity(key)}.json`
    );
  const readExisting = async (
    key: CredentialKey,
    ensureDirectory: boolean
  ): Promise<StoredCredential | null> => {
    if (ensureDirectory) {
      await privateDirectory(directory);
    } else {
      try {
        await assertPrivateDirectory(directory);
      } catch (error) {
        if (missing(error)) {
          return null;
        }
        throw error;
      }
    }
    let file;
    try {
      file = await open(
        pathFor(key),
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
      );
    } catch (error) {
      if (missing(error)) {
        return null;
      }
      throw error;
    }
    try {
      const info = await file.stat();
      if (
        !info.isFile() ||
        (info.mode & 0o077) !== 0 ||
        (process.getuid && info.uid !== process.getuid())
      ) {
        throw new PermitError(
          'Credential file must be owned by the current user with mode 0600'
        );
      }
      return storedCredentialSchema.parse(
        JSON.parse(await file.readFile('utf8'))
      );
    } finally {
      await file.close();
    }
  };
  return {
    delete: async (key) => {
      try {
        await assertPrivateDirectory(directory);
      } catch (error) {
        if (missing(error)) {
          return;
        }
        throw error;
      }
      await unlink(pathFor(key)).catch((error: unknown) => {
        if (!missing(error)) {
          throw error;
        }
      });
    },
    get: (key) => readExisting(key, true),
    readForDelete: async (key) => {
      const credential = await readExisting(key, false);
      return credential === null ? [] : [credential];
    },
    set: async (key, credential) => {
      await privateDirectory(directory);
      const target = pathFor(key);
      const temporary = `${target}.${randomUUID()}`;
      try {
        const file = await open(temporary, 'wx', 0o600);
        try {
          await file.writeFile(JSON.stringify(credential));
          await file.sync();
        } finally {
          await file.close();
        }
        await rename(temporary, target);
      } finally {
        await unlink(temporary).catch((error: unknown) => {
          if (!missing(error)) {
            throw error;
          }
        });
      }
    },
    storage: 'file',
  };
};
