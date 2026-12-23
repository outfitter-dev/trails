import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import * as fs from 'node:fs';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  ConflictError,
  InternalError,
  PermissionError,
  ValidationError,
} from '@ontrails/core';
import type { Result } from '@ontrails/core';
import { assertDryRunIsolated } from '@ontrails/testing';

import { createProjectFilesHost } from '../project-files-host.js';
import { projectFiles } from '../project-files.js';
import type { ProjectFileChanges, ProjectFiles } from '../project-files.js';

const expectOk = <T>(result: Result<T, Error>): T => {
  if (result.isErr()) {
    throw result.error;
  }
  return result.value;
};

const expectError = (result: Result<unknown, Error>): Error => {
  if (result.isOk()) {
    throw new Error('Expected an error');
  }
  return result.error;
};

const createLive = async (): Promise<ProjectFiles> =>
  expectOk(await projectFiles.create({ config: undefined, env: {} }));

const createMock = async (): Promise<ProjectFiles> => {
  if (projectFiles.mock === undefined) {
    throw new Error('Expected a mock');
  }
  return await projectFiles.mock();
};

let scratch: string;
let root: string;

beforeEach(() => {
  scratch = mkdtempSync(join(tmpdir(), 'project-files-'));
  root = join(scratch, 'app');
  mkdirSync(root);
});

afterEach(() => {
  rmSync(scratch, { force: true, recursive: true });
});

const openLive = async (): Promise<ProjectFileChanges> => {
  const files = await createLive();
  return expectOk(files.open(root));
};

const put = (path: string, content: string): void => {
  writeFileSync(join(root, path), content);
};
const text = (path: string): string => readFileSync(join(root, path), 'utf8');

describe('staging', () => {
  test('writes nothing until commit, and reads see what is staged', async () => {
    put('a.txt', 'old');
    put('from.txt', 'moved');
    const changes = await openLive();

    expectOk(changes.write('a.txt', 'new'));
    expectOk(changes.create('deep/b.txt', 'b'));
    expectOk(changes.rename('from.txt', 'to.txt'));

    expect(expectOk(changes.read('a.txt'))).toBe('new');
    expect(expectOk(changes.read('deep/b.txt'))).toBe('b');
    expect(expectOk(changes.read('from.txt'))).toBeUndefined();
    expect(expectOk(changes.read('to.txt'))).toBe('moved');
    expect(readdirSync(root).toSorted()).toEqual(['a.txt', 'from.txt']);
    expect(text('a.txt')).toBe('old');

    expect(expectOk(changes.commit())).toEqual({
      operations: [
        { kind: 'write', path: 'a.txt' },
        { kind: 'write', path: 'deep/b.txt' },
        { from: 'from.txt', kind: 'rename', to: 'to.txt' },
      ],
    });
    expect(readdirSync(root).toSorted()).toEqual(['a.txt', 'deep', 'to.txt']);
    expect(text('a.txt')).toBe('new');
    expect(text('deep/b.txt')).toBe('b');
    expect(text('to.txt')).toBe('moved');
  });

  test('refuses to create or move over something', async () => {
    put('a.txt', 'a');
    const changes = await openLive();
    expectOk(changes.create('b.txt', 'b'));

    for (const result of [
      changes.create('a.txt', 'x'),
      changes.create('b.txt', 'x'),
      changes.create('a.txt/child', 'x'),
      changes.rename('b.txt', 'a.txt'),
      changes.rename('missing.txt', 'c.txt'),
    ]) {
      expect(expectError(result)).toBeInstanceOf(ConflictError);
    }
  });

  test('removes a file on commit, and does nothing when there is none', async () => {
    put('a.txt', 'old');
    const changes = await openLive();

    expectOk(changes.remove('a.txt'));
    expectOk(changes.remove('missing/b.txt'));

    expect(expectOk(changes.read('a.txt'))).toBeUndefined();
    expect(text('a.txt')).toBe('old');
    expectOk(changes.commit());
    expect(existsSync(join(root, 'a.txt'))).toBe(false);
    expect(existsSync(join(root, 'missing'))).toBe(false);
  });

  test('removes a link and keeps the file it points to', async () => {
    put('a.txt', 'kept');
    symlinkSync('a.txt', join(root, 'link'));
    symlinkSync('nowhere', join(root, 'broken'));
    const changes = await openLive();

    expectOk(changes.remove('link'));
    expectOk(changes.remove('broken'));
    expect(readdirSync(root).toSorted()).toEqual(['a.txt', 'broken', 'link']);
    expectOk(changes.commit());

    expect(readdirSync(root)).toEqual(['a.txt']);
    expect(text('a.txt')).toBe('kept');
  });

  test('refuses to remove a link that changed after it was staged', async () => {
    put('a.txt', 'a');
    symlinkSync('a.txt', join(root, 'link'));
    const changes = await openLive();
    expectOk(changes.remove('link'));
    rmSync(join(root, 'link'));
    symlinkSync('elsewhere', join(root, 'link'));

    expect(expectError(changes.commit())).toBeInstanceOf(ConflictError);
    expect(readlinkSync(join(root, 'link'))).toBe('elsewhere');
  });

  test('puts a removed link back when a later removal fails', async () => {
    put('a.txt', 'a');
    symlinkSync('a.txt', join(root, 'link'));
    const changes = await openLive();
    expectOk(changes.remove('link'));
    expectOk(changes.remove('a.txt'));
    const { unlinkSync } = fs;
    const mocked = spyOn(fs, 'unlinkSync').mockImplementation((path) => {
      if (String(path).endsWith('a.txt')) {
        throw new Error('Simulated failure');
      }
      unlinkSync(path);
    });
    try {
      expectError(changes.commit());
    } finally {
      mocked.mockRestore();
    }

    expect(readlinkSync(join(root, 'link'))).toBe('a.txt');
    expect(text('a.txt')).toBe('a');
  });

  test('refuses to remove a directory', async () => {
    mkdirSync(join(root, 'dir'));
    const changes = await openLive();

    expect(expectError(changes.remove('dir'))).toBeInstanceOf(ConflictError);
  });

  test('a write that is moved away leaves only the new file', async () => {
    const changes = await openLive();
    expectOk(changes.create('a.txt', 'a'));
    expectOk(changes.rename('a.txt', 'b.txt'));
    expectOk(changes.commit());

    expect(readdirSync(root)).toEqual(['b.txt']);
  });

  test('keeps file permissions when replacing and moving', async () => {
    put('run.sh', 'old');
    put('move.sh', 'move');
    chmodSync(join(root, 'run.sh'), 0o750);
    chmodSync(join(root, 'move.sh'), 0o750);
    const changes = await openLive();
    expectOk(changes.write('run.sh', 'new'));
    expectOk(changes.rename('move.sh', 'moved.sh'));
    expectOk(changes.commit());

    for (const path of ['run.sh', 'moved.sh']) {
      expect(statSync(join(root, path)).mode % 0o1000).toBe(0o750);
    }
  });

  test('can open a root that does not exist yet', async () => {
    const files = await createLive();
    const changes = expectOk(files.open(join(root, 'new/app')));
    expectOk(changes.create('a.txt', 'a'));
    expectOk(changes.commit());

    expect(text('new/app/a.txt')).toBe('a');
  });
});

describe('paths', () => {
  test('refuses paths that leave the root', async () => {
    const changes = await openLive();

    for (const path of ['../out.txt', '/out.txt']) {
      expect(expectError(changes.write(path, 'x'))).toBeInstanceOf(
        PermissionError
      );
      expect(expectError(changes.read(path))).toBeInstanceOf(PermissionError);
    }
  });

  test.skipIf(process.platform === 'win32')(
    'a backslash is part of a name, not a way out of the root',
    async () => {
      const changes = await openLive();
      expectOk(changes.create('a\\..\\..\\out.txt', 'inside'));
      expectOk(changes.commit());

      expect(readdirSync(root)).toEqual(['a\\..\\..\\out.txt']);
      expect(readdirSync(scratch)).toEqual(['app']);
    }
  );

  test('refuses a link to a directory where a file is expected', async () => {
    mkdirSync(join(root, 'real'));
    symlinkSync('real', join(root, 'alias'));
    const changes = await openLive();

    for (const result of [changes.read('alias'), changes.write('alias', 'x')]) {
      expect(expectError(result)).toBeInstanceOf(ConflictError);
    }
  });

  test.skipIf(process.platform === 'win32')(
    'refuses a file whose permissions changed after staging',
    async () => {
      put('a.txt', 'before');
      const path = join(root, 'a.txt');
      chmodSync(path, 0o644);
      const changes = await openLive();
      expectOk(changes.write('a.txt', 'after'));
      chmodSync(path, 0o600);

      expect(expectError(changes.commit())).toBeInstanceOf(ConflictError);
      expect(text('a.txt')).toBe('before');
      expect(statSync(path).mode % 0o1000).toBe(0o600);
    }
  );

  test('refuses a root that became a link after staging', async () => {
    const outside = join(scratch, 'outside');
    mkdirSync(outside);
    writeFileSync(join(outside, 'b.txt'), 'outside');
    const changes = await openLive();
    expectOk(changes.create('a.txt', 'a'));
    rmSync(root, { recursive: true });
    symlinkSync(outside, root);

    expect(expectError(changes.read('b.txt'))).toBeInstanceOf(ConflictError);
    expect(expectError(changes.commit())).toBeInstanceOf(ConflictError);
    expect(readdirSync(outside)).toEqual(['b.txt']);
  });

  test('refuses links that leave the root or are broken', async () => {
    const outside = join(scratch, 'outside');
    mkdirSync(outside);
    writeFileSync(join(outside, 'secret.txt'), 'secret');
    symlinkSync(outside, join(root, 'linked'));
    symlinkSync(join(outside, 'secret.txt'), join(root, 'secret.txt'));
    symlinkSync(join(root, 'nowhere'), join(root, 'broken'));
    const changes = await openLive();

    for (const result of [
      changes.create('linked/new.txt', 'x'),
      changes.write('linked/secret.txt', 'x'),
      changes.read('linked/secret.txt'),
      changes.write('secret.txt', 'x'),
      changes.read('secret.txt'),
      changes.write('broken/new.txt', 'x'),
      changes.write('broken', 'x'),
    ]) {
      expect(expectError(result)).toBeInstanceOf(ValidationError);
    }
    expect(readdirSync(outside)).toEqual(['secret.txt']);
  });

  test('refuses a directory that became a link after staging', async () => {
    const outside = join(scratch, 'outside');
    mkdirSync(outside);
    const changes = await openLive();
    expectOk(changes.create('src/a.txt', 'a'));
    symlinkSync(outside, join(root, 'src'));

    expect(expectError(changes.commit())).toBeInstanceOf(ValidationError);
    expect(readdirSync(outside)).toEqual([]);
  });

  test('follows links that stay inside, and keeps them', async () => {
    mkdirSync(join(root, 'real'));
    put('real/a.txt', 'old');
    symlinkSync('real', join(root, 'alias'));
    symlinkSync('real/a.txt', join(root, 'a-link.txt'));
    const changes = await openLive();

    expectOk(changes.write('alias/a.txt', 'first'));
    expect(expectOk(changes.read('a-link.txt'))).toBe('first');
    expectOk(changes.write('a-link.txt', 'second'));
    expectOk(changes.commit());

    expect(text('real/a.txt')).toBe('second');
    expect(fs.lstatSync(join(root, 'a-link.txt')).isSymbolicLink()).toBe(true);
  });
});

describe('commit', () => {
  const stageAll = (changes: ProjectFileChanges): void => {
    expectOk(changes.write('replaced.txt', 'new'));
    expectOk(changes.create('made/deep/created.txt', 'new'));
    expectOk(changes.rename('from.txt', 'to.txt'));
    expectOk(changes.create('last.txt', 'new'));
  };

  test.each([
    ['replacing a file', 'writeFileSync', 1],
    ['creating a file', 'writeFileSync', 2],
    ['moving a file', 'writeFileSync', 3],
    ['the last write', 'writeFileSync', 4],
    ['removing the old name', 'unlinkSync', 1],
  ] as const)(
    'restores every file when %s fails',
    async (_step, method, failingCall) => {
      put('replaced.txt', 'old');
      put('from.txt', 'moved');
      const changes = await openLive();
      stageAll(changes);
      const real: (...args: never[]) => unknown = fs[method];
      let calls = 0;
      const mocked = spyOn(fs, method).mockImplementation(((
        ...args: never[]
      ) => {
        calls += 1;
        if (calls === failingCall) {
          throw new Error('Simulated failure');
        }
        return real(...args);
      }) as never);
      try {
        const error = expectError(changes.commit());

        expect(error).toBeInstanceOf(InternalError);
        expect(error.message).toContain('No files were changed.');
      } finally {
        mocked.mockRestore();
      }
      expect(readdirSync(root).toSorted()).toEqual([
        'from.txt',
        'replaced.txt',
      ]);
      expect(text('replaced.txt')).toBe('old');
      expect(text('from.txt')).toBe('moved');

      expectOk(changes.commit());
      expect(text('replaced.txt')).toBe('new');
    }
  );

  test.skipIf(process.getuid?.() === 0 || process.platform === 'win32')(
    'refuses to replace a read-only file, and changes nothing',
    async () => {
      put('locked.txt', 'old');
      chmodSync(join(root, 'locked.txt'), 0o400);
      const changes = await openLive();
      expectOk(changes.create('new.txt', 'new'));
      expectOk(changes.write('locked.txt', 'new'));

      expect(expectError(changes.commit()).message).toBe(
        'Failed to write "locked.txt". No files were changed.'
      );
      expect(readdirSync(root)).toEqual(['locked.txt']);
      expect(text('locked.txt')).toBe('old');
    }
  );

  test('refuses when a file changed or appeared after staging', async () => {
    put('a.txt', 'old');
    const changed = await openLive();
    expectOk(changed.create('other.txt', 'other'));
    expectOk(changed.write('a.txt', 'new'));
    put('a.txt', 'edited by hand');

    expect(expectError(changed.commit())).toBeInstanceOf(ConflictError);
    expect(text('a.txt')).toBe('edited by hand');

    const appeared = await openLive();
    expectOk(appeared.write('b.txt', 'new'));
    put('b.txt', 'made by hand');

    expect(expectError(appeared.commit())).toBeInstanceOf(ConflictError);
    expect(text('b.txt')).toBe('made by hand');
    expect(existsSync(join(root, 'other.txt'))).toBe(false);
  });
});

describe('TypeScript host', () => {
  test.each([
    ['UTF-16 LE', false],
    ['UTF-16 BE', true],
  ])('reads a %s config', async (_name, bigEndian) => {
    const json = '{ "include": ["src"] }';
    const encoded = Buffer.from(`\uFEFF${json}`, 'utf16le');
    writeFileSync(
      join(root, 'tsconfig.json'),
      bigEndian ? encoded.swap16() : encoded
    );
    const host = createProjectFilesHost(await createLive());

    expect(host.readFile(join(root, 'tsconfig.json'))).toBe(json);
  });

  test('prefers a staged config over a UTF-16 one on disk', async () => {
    writeFileSync(
      join(root, 'tsconfig.json'),
      Buffer.from('\uFEFF{ "include": ["old"] }', 'utf16le')
    );
    const live = await createLive();
    const staged = live.fork();
    const changes = expectOk(staged.open(root));
    expectOk(changes.write('tsconfig.json', '{ "include": ["new"] }'));
    expectOk(changes.commit());

    expect(
      createProjectFilesHost(staged).readFile(join(root, 'tsconfig.json'))
    ).toBe('{ "include": ["new"] }');
  });
});

describe('dry run', () => {
  const read = (files: ProjectFiles, path: string): string | undefined =>
    expectOk(expectOk(files.open(root)).read(path));
  const writeOne = (files: ProjectFiles, path: string): void => {
    const changes = expectOk(files.open(root));
    expectOk(changes.write(path, 'staged'));
    expectOk(changes.commit());
  };

  test('keeps commits away from the disk and from the mock', async () => {
    put('a.txt', 'old');
    for (const live of [await createLive(), await createMock()]) {
      await assertDryRunIsolated(projectFiles, {
        live,
        snapshot: (files) => read(files, 'a.txt') ?? null,
        write: (files) => {
          writeOne(files, 'a.txt');
        },
      });
    }
    expect(text('a.txt')).toBe('old');
  });

  test('a later open sees an earlier commit, under any name for the root', async () => {
    symlinkSync(root, join(scratch, 'alias'));
    const { dryRun } = projectFiles;
    if (dryRun === undefined) {
      throw new Error('Expected a dry run');
    }
    const { instance } = expectOk(await dryRun(await createLive()));
    writeOne(instance, 'src/a.txt');

    const later = expectOk(instance.open(join(scratch, 'alias')));

    expect(expectOk(later.read('src/a.txt'))).toBe('staged');
    expect(expectError(later.create('src/a.txt', 'x'))).toBeInstanceOf(
      ConflictError
    );
    expect(readdirSync(root)).toEqual([]);
  });

  test('two mocks share nothing', async () => {
    const first = await createMock();
    const second = await createMock();
    writeOne(first, 'a.txt');

    expect(read(first, 'a.txt')).toBe('staged');
    expect(read(second, 'a.txt')).toBeUndefined();
  });
});
