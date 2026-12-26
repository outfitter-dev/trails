import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { assertAppModuleOpensNoCli } from '../app-module.js';
import { runWarden } from '../cli.js';
import { resolveWardenTopoTargets } from '../command.js';

const roots: string[] = [];

const writeApp = (source: string): { modulePath: string; root: string } => {
  const root = mkdtempSync(join(tmpdir(), 'warden-app-module-'));
  roots.push(root);
  mkdirSync(join(root, 'src'));
  const modulePath = join(root, 'src/app.ts');
  writeFileSync(modulePath, source);
  return { modulePath, root };
};

const withSurface = (packageName: string, open: string): string => `
import { topo } from '@ontrails/core';
import { surface } from '${packageName}';

export const app = topo('demo', {});
${open}
`;

afterEach(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { force: true, recursive: true });
  }
});

describe('assertAppModuleOpensNoCli', () => {
  test('refuses a topo module that opens a CLI on import', () => {
    const { modulePath } = writeApp(
      withSurface('@ontrails/commander', 'await surface(app);')
    );
    expect(() => assertAppModuleOpensNoCli(modulePath)).toThrow(
      'opens a CLI surface on line 6'
    );
  });

  test('allows a CLI opened only when the module is the entry point', () => {
    const { modulePath } = writeApp(
      withSurface(
        '@ontrails/commander',
        'if (import.meta.main) {\n  await surface(app);\n}'
      )
    );
    expect(() => assertAppModuleOpensNoCli(modulePath)).not.toThrow();
  });

  test('leaves other surfaces to the no-top-level-surface warning', () => {
    const { modulePath } = writeApp(
      withSurface('@ontrails/hono', 'await surface(app);')
    );
    expect(() => assertAppModuleOpensNoCli(modulePath)).not.toThrow();
  });

  test('leaves a directory for the import to resolve', () => {
    const { root } = writeApp(
      withSurface('@ontrails/commander', 'await surface(app);')
    );
    expect(() => assertAppModuleOpensNoCli(join(root, 'src'))).not.toThrow();
  });

  test('leaves a missing file for the import to report', () => {
    expect(() =>
      assertAppModuleOpensNoCli('/nonexistent/src/app.ts')
    ).not.toThrow();
  });
});

test('Warden reports the module and still runs its source rules', async () => {
  const { root } = writeApp(
    withSurface('@ontrails/commander', 'await surface(app);')
  );
  const targets = await resolveWardenTopoTargets({
    rootDir: root,
    strict: false,
  });
  expect(targets.topos).toEqual([]);
  expect(
    targets.diagnostics.map(({ message }) => message).join('\n')
  ).toContain('separate entry file');

  const report = await runWarden({ rootDir: root });
  expect(report.diagnostics.map(({ rule }) => rule)).toContain(
    'no-top-level-surface'
  );
});
