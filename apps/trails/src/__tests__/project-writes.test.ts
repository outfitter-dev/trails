import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { PermissionError, ValidationError } from '@ontrails/core';

import {
  projectPathExists,
  resolveProjectDir,
  validateProjectName,
  validateTrailId,
} from '../project-writes.js';

describe('project path helpers', () => {
  test('rejects path-shaped project names before resolving a project directory', () => {
    for (const name of ['../outside', 'nested/name', 'bad\nname']) {
      const result = validateProjectName(name);
      expect(result.isErr()).toBe(true);
      if (result.isErr()) {
        expect(result.error).toBeInstanceOf(ValidationError);
      }
    }
  });

  test('rejects path-shaped trail ids before deriving file or export names', () => {
    for (const id of ['../outside', 'entity..show', 'entity.show-now']) {
      const result = validateTrailId(id);
      expect(result.isErr()).toBe(true);
      if (result.isErr()) {
        expect(result.error).toBeInstanceOf(ValidationError);
      }
    }
  });

  test('contains project directories and paths under their root', () => {
    const root = mkdtempSync(join(tmpdir(), 'trails-project-writes-'));
    try {
      const projectDir = resolveProjectDir(root, 'safe-project').unwrap();
      const sourcePath = join(projectDir, 'before.ts');

      expect(projectPathExists(projectDir, sourcePath).unwrap()).toBe(false);
      mkdirSync(projectDir);
      writeFileSync(sourcePath, '');
      expect(projectPathExists(projectDir, sourcePath).unwrap()).toBe(true);

      const outside = projectPathExists(projectDir, join(root, 'outside.ts'));
      expect(outside.isErr() && outside.error).toBeInstanceOf(PermissionError);
    } finally {
      rmSync(root, { force: true, recursive: true });
    }
  });
});
