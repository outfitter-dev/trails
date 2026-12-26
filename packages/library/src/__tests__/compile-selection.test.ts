import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Layer } from '@ontrails/core';

import { compile } from '../compile.js';
import type { CompileOptions } from '../compile.js';
import type { SurfaceLibraryOptions } from '../surface.js';
import { selectionApp } from './fixtures/selection-app.js';

const repoRoot = fileURLToPath(new URL('../../../../', import.meta.url));

const options = {
  appExportName: 'selectionApp',
  appImportPath: '../selection-app',
  packageName: '@fixture/selection',
};

interface GeneratedClient {
  readonly call: Readonly<Record<string, unknown>>;
}

interface GeneratedResult {
  readonly isOk: () => boolean;
  readonly unwrap: () => unknown;
}

interface GeneratedPackage {
  readonly client: {
    readonly createClient: (
      options?: SurfaceLibraryOptions
    ) => Promise<GeneratedClient>;
    readonly rootClient: GeneratedClient;
  };
  readonly index: Readonly<
    Record<string, (input: unknown) => Promise<unknown>>
  >;
  readonly result: Readonly<
    Record<string, (input: unknown) => Promise<GeneratedResult>>
  > & {
    readonly call: (
      id: string,
      input: unknown,
      options?: SurfaceLibraryOptions
    ) => Promise<GeneratedResult>;
  };
  readonly schemas: Readonly<Record<string, unknown>>;
}

let tempRoot = '';

beforeAll(async () => {
  tempRoot = await mkdtemp(join(tmpdir(), 'trails-library-selection-'));
  const scope = join(tempRoot, 'node_modules', '@ontrails');
  await mkdir(scope, { recursive: true });
  for (const name of ['core', 'library']) {
    await symlink(join(repoRoot, 'packages', name), join(scope, name), 'dir');
  }
});

afterAll(async () => {
  await rm(tempRoot, { force: true, recursive: true });
});

const load = async (
  name: string,
  selection: Pick<CompileOptions, 'exclude' | 'include'>
): Promise<GeneratedPackage> => {
  const root = join(tempRoot, name);
  const plan = compile(selectionApp, { ...options, ...selection });
  for (const file of plan.files) {
    const target = join(root, file.path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, file.content);
  }
  await symlink(
    join(repoRoot, 'packages/library/src/__tests__/fixtures/selection-app.ts'),
    join(root, 'selection-app.ts'),
    'file'
  );
  const [client, index, result, schemas] = await Promise.all(
    ['client', 'index', 'result', 'schemas'].map(
      (file) => import(join(root, 'src', `${file}.ts`))
    )
  );
  return { client, index, result, schemas };
};

describe('compile trail selection', () => {
  test.each([
    ['exclude', { exclude: ['user.purge-all'] }],
    ['include', { include: ['user.purge.all', 'user.list'] }],
  ])('%s holds when the generated package runs', async (name, selection) => {
    const generated = await load(name, selection);

    expect(await generated.index['userPurgeAll']?.({})).toEqual({
      ran: 'user.purge.all',
    });
    const held = await generated.result['userPurgeAll']?.({});
    expect(held?.unwrap()).toEqual({ ran: 'user.purge.all' });
    expect(Object.keys(generated.schemas)).toContain('userPurgeAllInputSchema');
    expect(Object.keys(generated.client.rootClient.call).toSorted()).toEqual([
      'userList',
      'userPurgeAll',
    ]);
  });

  test.each([
    ['exclude', { exclude: ['user.purge-all'] }],
    ['include', { include: ['user.purge.all', 'user.list'] }],
  ])(
    'a caller of createClient can narrow an %s package but not widen it',
    async (name, selection) => {
      const { client } = await load(`narrow-${name}`, selection);
      const callsFor = async (caller: SurfaceLibraryOptions) => {
        const narrowed = await client.createClient(caller);
        return Object.keys(narrowed.call).toSorted();
      };

      expect(await callsFor({ exclude: ['user.list'] })).toEqual([
        'userPurgeAll',
      ]);
      expect(await callsFor({ include: ['user.list'] })).toEqual(['userList']);
      expect(await callsFor({ include: ['user.purge.*'] })).toEqual([
        'userPurgeAll',
      ]);
      expect(
        await callsFor({ include: ['user.purge-all', 'user.list'] })
      ).toEqual(['userList']);
      expect(await callsFor({ include: ['user.purge-all'] })).toEqual([]);
      expect(await callsFor({ include: [] })).toEqual([
        'userList',
        'userPurgeAll',
      ]);
    }
  );

  test('a trail that lost its export name stays callable by id', async () => {
    const { client, result } = await load('collision', {
      include: ['user.**'],
    });
    const [winner, loser] = ['user.purge-all', 'user.purge.all'];
    const direct = await result.call(loser, {});
    expect(direct.unwrap()).toEqual({ ran: loser });
    const named = await result['userPurgeAll']?.({});
    expect(named?.unwrap()).toEqual({ ran: winner });

    // Leaving out the trail that holds the name must not hand the name over.
    const narrowed = await client.createClient({ exclude: [winner] });
    expect(Object.keys(narrowed.call)).toEqual(['userList']);
    const refused = await result.call(loser, {}, { exclude: [winner] });
    expect(refused.isOk()).toBe(false);
  });

  test('a caller cannot add an internal trail to a package compiled without selectors', async () => {
    const { client, result } = await load('unselected', {});
    const include = ['user.audit', 'user.list'];
    const widened = await client.createClient({ include });
    expect(Object.keys(widened.call)).toEqual(['userList']);
    const direct = await result.call('user.audit', {}, { include });
    expect(direct.isOk()).toBe(false);
  });

  test('layers cannot be written into a package', () => {
    const layer: Layer = {
      name: 'trace',
      wrap: (_trail, implementation) => implementation,
    };
    // A JavaScript caller can still pass what the type rules out.
    const withLayers = {
      ...options,
      exclude: ['user.purge-all'],
      layers: [layer],
    } as unknown as CompileOptions;
    expect(() => compile(selectionApp, withLayers)).toThrow(
      'compile() cannot write layers into a generated package'
    );
  });
});
