import { describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { ValidationError } from '@ontrails/core';

import {
  loadTrailsConfigFileValue,
  loadTrailsConfigValue,
} from '../trails-config-file.js';

const makeTempDir = (): Promise<string> =>
  mkdtemp(join(tmpdir(), 'trails-config-file-'));

const writeFile = async (
  rootDir: string,
  relativePath: string,
  content: string
): Promise<string> => {
  const filePath = join(rootDir, relativePath);
  await mkdir(dirname(filePath), { recursive: true });
  await Bun.write(filePath, content);
  return filePath;
};

describe('Trails config file loading', () => {
  test('loads JSON config files', async () => {
    const rootDir = await makeTempDir();
    try {
      const configPath = await writeFile(
        rootDir,
        'trails.config.json',
        '{"release":{"rules":[]}}\n'
      );

      await expect(loadTrailsConfigFileValue(configPath)).resolves.toEqual({
        release: { rules: [] },
      });
    } finally {
      await rm(rootDir, { force: true, recursive: true });
    }
  });

  test('reads the YAML words yes, no, on and off as strings', async () => {
    const rootDir = await makeTempDir();
    try {
      const configPath = await writeFile(
        rootDir,
        'trails.config.yaml',
        'on: push\nanswers: [yes, no, off]\nenabled: true\n'
      );

      await expect(loadTrailsConfigFileValue(configPath)).resolves.toEqual({
        answers: ['yes', 'no', 'off'],
        enabled: true,
        on: 'push',
      });
    } finally {
      await rm(rootDir, { force: true, recursive: true });
    }
  });

  test.each([
    ['an unquoted TOML string', 'trails.config.toml', 'output = plain\n'],
    ['two TOML pairs on one line', 'trails.config.toml', 'a = 1 b = 2\n'],
    [
      'a TOML integer past the safe range',
      'trails.config.toml',
      'big = 9007199254740993\n',
    ],
    ['an empty JSONC file', 'trails.config.jsonc', ''],
    ['unfinished JSONC', 'trails.config.jsonc', '{ "output": \n'],
    ['unfinished YAML', 'trails.config.yaml', 'rules: [one, two\n'],
  ])('rejects %s as a ValidationError', async (_label, fileName, content) => {
    const rootDir = await makeTempDir();
    try {
      const configPath = await writeFile(rootDir, fileName, content);
      const error: unknown = await loadTrailsConfigFileValue(configPath).catch(
        (error_: unknown) => error_
      );

      expect(error).toBeInstanceOf(ValidationError);
      expect(error).toMatchObject({
        cause: expect.any(SyntaxError),
        context: { path: configPath },
      });
    } finally {
      await rm(rootDir, { force: true, recursive: true });
    }
  });

  test('loads module config files', async () => {
    const rootDir = await makeTempDir();
    try {
      const configPath = await writeFile(
        rootDir,
        'trails.config.ts',
        'export default { release: { rules: [] } };\n'
      );

      await expect(loadTrailsConfigFileValue(configPath)).resolves.toEqual({
        release: { rules: [] },
      });
    } finally {
      await rm(rootDir, { force: true, recursive: true });
    }
  });

  test('rejects multiple sibling Trails config files', async () => {
    const rootDir = await makeTempDir();
    try {
      await writeFile(rootDir, 'trails.config.ts', 'export default {};\n');
      await writeFile(rootDir, 'trails.config.json', '{}\n');

      await expect(loadTrailsConfigValue({ rootDir })).rejects.toThrow(
        'Multiple Trails config files found'
      );
    } finally {
      await rm(rootDir, { force: true, recursive: true });
    }
  });
});
