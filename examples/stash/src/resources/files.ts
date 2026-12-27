/**
 * Where the contents of snippet files live.
 *
 * Under Bun they stay in the revision row, so one SQLite file holds
 * everything. On Workers each file is an object in the `stash.files` bucket,
 * and the row keeps its key. Reading handles both kinds of row.
 */

import { blob, createBlobMock } from '@ontrails/blob';
import type { BlobStorage } from '@ontrails/blob';
import {
  InternalError,
  Result,
  TrailsError,
  ValidationError,
} from '@ontrails/core';
import type { BlobRef } from '@ontrails/core';

import { keepsFilesInRows } from '#platform';

import type { StashFile, StoredFile } from '../store.js';

export type FileStorage = BlobStorage;

const bucket = blob('stash.files', {
  description: 'Contents of snippet files, when they are not in the store.',
});

export const files: typeof bucket = Object.freeze({
  ...bucket,
  // Under Bun nothing is put in it, so an empty one is enough, also for a dry
  // run. On Workers it must come from the R2 binding.
  ...(keepsFilesInRows ? { create: () => Result.ok(createBlobMock()) } : {}),
  dryRun: () => Result.ok({ instance: createBlobMock() }),
});

/** Turn a storage failure into a `Result`. Anything else is a bug and throws. */
const attempt = async <T>(
  work: () => Promise<T>
): Promise<Result<T, Error>> => {
  try {
    return Result.ok(await work());
  } catch (error) {
    if (error instanceof TrailsError) {
      return Result.err(error);
    }
    throw error;
  }
};

const decode = (
  name: string,
  encoding: StashFile['encoding'],
  content: string
): Result<Uint8Array, Error> => {
  if (encoding === 'utf8') {
    return Result.ok(new TextEncoder().encode(content));
  }
  try {
    return Result.ok(
      Uint8Array.from(atob(content), (char) => char.codePointAt(0) ?? 0)
    );
  } catch {
    return Result.err(
      new ValidationError(`The content of "${name}" is not valid base64`)
    );
  }
};

const encode = (encoding: StashFile['encoding'], bytes: Uint8Array): string =>
  encoding === 'utf8'
    ? new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes)
    : btoa(Array.from(bytes, (byte) => String.fromCodePoint(byte)).join(''));

/** Delete the stored contents of files. Contents in a row go with the row. */
export const removeFiles = async (
  storage: FileStorage,
  stored: readonly StoredFile[]
): Promise<Result<void, Error>> =>
  await attempt(async () => {
    for (const { key } of stored) {
      if (key !== undefined) {
        await storage.delete(key);
      }
    }
  });

/**
 * Delete everything stored for a snippet. It asks the bucket what is there, so
 * it can run again after a failure, when the rows with the keys are gone.
 */
export const removeSnippetFiles = async (
  storage: FileStorage,
  snippetId: string
): Promise<Result<void, Error>> =>
  await attempt(async () => {
    let cursor: string | undefined;
    const keys: string[] = [];
    do {
      const page = await storage.list({
        ...(cursor === undefined ? {} : { cursor }),
        prefix: `${snippetId}/`,
      });
      keys.push(...page.objects.map(({ key }) => key));
      cursor = page.complete ? undefined : page.cursor;
    } while (cursor !== undefined);
    for (const key of keys) {
      await storage.delete(key);
    }
  });

/** Store the contents of new files, and return what their row should hold. */
export const storeFiles = async (
  storage: FileStorage,
  snippetId: string,
  contents: readonly StashFile[]
): Promise<Result<StoredFile[], Error>> => {
  const decoded = Result.combine(
    contents.map((file) =>
      decode(file.name, file.encoding, file.content).map((bytes) => ({
        bytes,
        file,
      }))
    )
  );
  if (decoded.isErr()) {
    return decoded;
  }
  if (keepsFilesInRows) {
    return Result.ok([...contents]);
  }
  const stored: StoredFile[] = [];
  const written = await attempt(async () => {
    for (const { bytes, file } of decoded.value) {
      const key = `${snippetId}/${crypto.randomUUID()}`;
      stored.push({
        encoding: file.encoding,
        key,
        language: file.language,
        name: file.name,
      });
      await storage.put(key, bytes);
    }
  });
  if (written.isErr()) {
    await removeFiles(storage, stored);
    return written;
  }
  return Result.ok(stored);
};

/** Open one file. A stored one is a stream that has not been read yet. */
export const openFile = async (
  storage: FileStorage,
  { content, encoding, key, name }: StoredFile
): Promise<Result<Pick<BlobRef, 'data' | 'size'>, Error>> => {
  if (content !== undefined) {
    return decode(name, encoding, content).map((data) => ({
      data,
      size: data.byteLength,
    }));
  }
  const object = await attempt(async () =>
    key === undefined ? null : await storage.get(key)
  );
  return object.flatMap((found) =>
    found === null
      ? Result.err(new InternalError(`The content of "${name}" is missing`))
      : Result.ok(found)
  );
};

/** Read files whole, the way the trails show them. */
export const readFiles = async (
  storage: FileStorage,
  stored: readonly StoredFile[]
): Promise<Result<StashFile[], Error>> => {
  const contents: StashFile[] = [];
  for (const { key, ...file } of stored) {
    if (file.content !== undefined) {
      contents.push({ ...file, content: file.content });
      continue;
    }
    const opened = await openFile(storage, { ...file, key });
    if (opened.isErr()) {
      return opened;
    }
    const { data } = opened.value;
    const read = await attempt(async () =>
      data instanceof Uint8Array
        ? data
        : new Uint8Array(await new Response(data).arrayBuffer())
    );
    if (read.isErr()) {
      return read;
    }
    const content = encode(file.encoding, read.value);
    contents.push({ ...file, content });
  }
  return Result.ok(contents);
};
