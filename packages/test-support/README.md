# @ontrails/test-support

Private helpers for this repository's own tests. Nothing here ships, so apps that test their trails use [`@ontrails/testing`](../testing/README.md) instead.

The root `package.json` declares this package, so every workspace and `scripts/` can import it without listing it.

## Temporary directories

`testTempDir` makes a directory that belongs to the test that asked for it. Bun removes it when that test ends, whether it passed, failed or timed out.

```typescript
import { testTempDir } from '@ontrails/test-support';
import { expect, test } from 'bun:test';
import { join } from 'node:path';

test('reads the package name', async () => {
  const root = testTempDir('trails-config-', {
    files: { 'package.json': '{"name":"demo"}\n' },
  });

  const manifest = await Bun.file(join(root, 'package.json')).json();
  expect(manifest.name).toBe('demo');
});
```

Call it in a test, in a function the test calls, or in `beforeEach`. An `afterEach` hook still sees the directory.

`suiteTempDir` makes one directory for a whole `describe` block or file. Call it where you would write `afterAll`, and read `path` from a hook or a test:

```typescript
import { suiteTempDir } from '@ontrails/test-support';
import { beforeAll, describe, expect, test } from 'bun:test';
import { join } from 'node:path';

describe('generated package', () => {
  const workspace = suiteTempDir('trails-library-');

  beforeAll(async () => {
    await Bun.write(join(workspace.path, 'package.json'), '{}\n');
  });

  test('has a manifest', async () => {
    const manifest = Bun.file(join(workspace.path, 'package.json'));
    expect(await manifest.exists()).toBe(true);
  });
});
```

Three things to watch:

- Do not call `testTempDir` in `beforeAll`. Bun ends its scope with the hook, so the directory is gone before the first test. Use `suiteTempDir`.
- `testTempDir` throws in `test.concurrent`, because Bun cannot tell which concurrent test is asking. Use `suiteTempDir` there.
- Stop servers and child processes, and close databases, before the test ends. Use `finally` or `afterEach`; both run before the directory is removed.

Both return the path as the operating system gives it. On macOS that path goes through a symbolic link, so call `realpath` in a test that compares canonical paths.

## Keep a directory to look at it

Set `TRAILS_KEEP_TEST_DIRS=1` and run the test file with `bun test`. Each directory stays and its path is printed.

```bash
TRAILS_KEEP_TEST_DIRS=1 bun test packages/config/src/__tests__/workspace-config.test.ts
```
