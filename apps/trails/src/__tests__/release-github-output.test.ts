import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { appendGitHubOutput } from '../release/github-output.js';

describe('appendGitHubOutput', () => {
  let dir: string | undefined;

  afterEach(() => {
    if (dir !== undefined) {
      rmSync(dir, { force: true, recursive: true });
      dir = undefined;
    }
  });

  const outputFile = (initial?: string): string => {
    dir = mkdtempSync(join(tmpdir(), 'trails-github-output-'));
    const path = join(dir, 'output');
    if (initial !== undefined) {
      writeFileSync(path, initial);
    }
    return path;
  };

  test('keeps outputs the step wrote earlier', async () => {
    const path = outputFile('release_sha=abc123\n');

    await appendGitHubOutput(path, { decision: 'auto', should_publish: true });

    expect(readFileSync(path, 'utf8')).toBe(
      'release_sha=abc123\ndecision=auto\nshould_publish=true\n'
    );
  });

  test('creates the file and writes undefined as an empty value', async () => {
    const path = outputFile();

    await appendGitHubOutput(path, { channel: undefined, version: '0.9.0' });

    expect(readFileSync(path, 'utf8')).toBe('channel=\nversion=0.9.0\n');
  });

  test('does nothing without an output path', async () => {
    await expect(
      appendGitHubOutput(undefined, { decision: 'auto' })
    ).resolves.toBeUndefined();
  });
});
