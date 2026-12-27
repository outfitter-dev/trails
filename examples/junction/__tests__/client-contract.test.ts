import { expect, test } from 'bun:test';
import { fileURLToPath } from 'node:url';

import { generateClient } from '@ontrails/client/generate';

test('the example ships the exact client that its committed lock derives', async () => {
  const lock = await Bun.file(
    new URL('../trails.lock', import.meta.url)
  ).json();
  const source = generateClient(lock);
  if (source.isErr()) {
    throw source.error;
  }
  const committed = await Bun.file(
    new URL('../src/generated/client.ts', import.meta.url)
  ).text();
  expect(committed).toBe(source.value);
});

test('the typed consumer bundles for browsers without server or generator imports', async () => {
  const build = await Bun.build({
    entrypoints: [fileURLToPath(new URL('../src/client.ts', import.meta.url))],
    format: 'esm',
    metafile: true,
    target: 'browser',
  });
  expect(build.logs).toEqual([]);
  expect(build.success).toBe(true);
  if (!build.metafile) {
    throw new Error('Browser build did not report its inputs');
  }
  const inputs = Object.keys(build.metafile.inputs);
  expect(inputs.some((path) => path.endsWith('/generated/client.ts'))).toBe(
    true
  );
  for (const input of inputs) {
    expect(input).not.toMatch(
      /packages\/(?:source|topography)\/|http\/src\/(?!protocol\.ts)|rpc\/src\/(?:kernel|websocket)|client\/src\/generate|oxc-parser/
    );
  }
  const text = await build.outputs[0]?.text();
  expect(text).not.toMatch(/from ['"](?:node:|bun:)/);
});
