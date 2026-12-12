import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { z } from 'zod';

import {
  InternalError,
  PermissionError,
  ValidationError,
} from '@ontrails/core';

import { env } from '../extensions.js';
import {
  resolveUserConfig,
  userConfigPath,
  writeUserConfig,
} from '../user-config.js';

const schema = z.object({
  endpoint: env(z.string(), 'TRAILS_ENDPOINT').default('default'),
  nested: z.object({ enabled: z.boolean().default(false) }).default({}),
});

const permissions = async (path: string): Promise<number> => {
  const stats = await lstat(path);
  return stats.mode % 0o1000;
};

describe('user-scoped config', () => {
  let root: string;
  let configHome: string;
  let homeDir: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'trails-user-config-'));
    configHome = join(root, 'xdg');
    homeDir = join(root, 'home');
    await mkdir(homeDir);
  });

  afterEach(async () => {
    await rm(root, { force: true, recursive: true });
  });

  test('creates a missing config home below a symlinked home directory', async () => {
    const homeLink = join(root, 'linked-home');
    await symlink(homeDir, homeLink, 'dir');
    const options = { env: {}, homeDir: homeLink };
    const saved = await writeUserConfig(
      'wayfinder',
      { endpoint: 'saved' },
      options
    );
    expect(saved.unwrap()).toBe(
      join(homeLink, '.config', 'wayfinder', 'config.json')
    );
    expect(await permissions(join(homeDir, '.config'))).toBe(0o700);
    const result = await resolveUserConfig('wayfinder', schema, options);
    expect(result.unwrap().endpoint).toBe('saved');
  });

  test('resolves XDG_CONFIG_HOME and ~/.config fallbacks', () => {
    expect(
      userConfigPath('wayfinder', {
        env: { XDG_CONFIG_HOME: configHome },
        homeDir,
      })
    ).toBe(join(configHome, 'wayfinder', 'config.json'));
    expect(userConfigPath('wayfinder', { env: {}, homeDir })).toBe(
      join(homeDir, '.config', 'wayfinder', 'config.json')
    );
    expect(
      userConfigPath('wayfinder', {
        env: { XDG_CONFIG_HOME: 'relative-config' },
        homeDir,
      })
    ).toBe(join(homeDir, '.config', 'wayfinder', 'config.json'));
  });

  test('merges flag > env > user config > defaults', async () => {
    const path = userConfigPath('wayfinder', {
      env: { XDG_CONFIG_HOME: configHome },
      homeDir,
    });
    await mkdir(join(configHome, 'wayfinder'), { recursive: true });
    await writeFile(
      path,
      JSON.stringify({ endpoint: 'user', nested: { enabled: true } })
    );

    const fromUser = await resolveUserConfig('wayfinder', schema, {
      defaults: { endpoint: 'explicit-default' },
      env: { XDG_CONFIG_HOME: configHome },
      homeDir,
    });
    expect(fromUser.unwrap()).toEqual({
      endpoint: 'user',
      nested: { enabled: true },
    });

    const fromEnv = await resolveUserConfig('wayfinder', schema, {
      env: {
        TRAILS_ENDPOINT: 'environment',
        XDG_CONFIG_HOME: configHome,
      },
      homeDir,
    });
    expect(fromEnv.unwrap().endpoint).toBe('environment');

    const fromFlag = await resolveUserConfig('wayfinder', schema, {
      env: {
        TRAILS_ENDPOINT: 'environment',
        XDG_CONFIG_HOME: configHome,
      },
      flags: { endpoint: 'flag' },
      homeDir,
    });
    expect(fromFlag.unwrap().endpoint).toBe('flag');
  });

  test('applies whole-object and field defaults when the user file is missing', async () => {
    const rootDefaultSchema = z
      .object({ endpoint: z.string() })
      .default({ endpoint: 'root-default' });

    const fromRootDefault = await resolveUserConfig(
      'root-default',
      rootDefaultSchema,
      { env: { XDG_CONFIG_HOME: configHome }, homeDir }
    );
    expect(fromRootDefault.unwrap()).toEqual({ endpoint: 'root-default' });

    const fromFieldDefaults = await resolveUserConfig(
      'field-defaults',
      schema,
      {
        env: { XDG_CONFIG_HOME: configHome },
        homeDir,
      }
    );
    expect(fromFieldDefaults.unwrap()).toEqual({
      endpoint: 'default',
      nested: {},
    });
  });

  test('applies environment bindings through wrapped root schemas', async () => {
    const path = userConfigPath('wayfinder', {
      env: { XDG_CONFIG_HOME: configHome },
      homeDir,
    });
    await mkdir(join(configHome, 'wayfinder'), { recursive: true });
    await writeFile(path, JSON.stringify({ endpoint: 'saved' }));
    const objectSchema = z.object({
      endpoint: env(z.string(), 'TRAILS_ENDPOINT'),
    });

    for (const wrappedSchema of [
      objectSchema.optional(),
      objectSchema.default({ endpoint: 'root-default' }),
    ]) {
      const resolved = await resolveUserConfig('wayfinder', wrappedSchema, {
        env: {
          TRAILS_ENDPOINT: 'environment',
          XDG_CONFIG_HOME: configHome,
        },
        homeDir,
      });
      expect(resolved.unwrap()).toEqual({ endpoint: 'environment' });
    }
  });

  test('atomically writes owner-only JSON without changing existing directory modes', async () => {
    const appDirectory = join(configHome, 'wayfinder');
    const existingPath = join(appDirectory, 'config.json');
    await mkdir(appDirectory, { mode: 0o755, recursive: true });
    await writeFile(existingPath, '{"endpoint":"old"}\n', { mode: 0o644 });
    const existingStats = await lstat(existingPath);

    const written = await writeUserConfig(
      'wayfinder',
      { endpoint: 'private' },
      { env: { XDG_CONFIG_HOME: configHome }, homeDir }
    );
    expect(written.isOk()).toBe(true);

    const path = written.unwrap();
    expect(JSON.parse(await readFile(path, 'utf8'))).toEqual({
      endpoint: 'private',
    });
    const fileStats = await lstat(path);
    const configHomeStats = await lstat(configHome);
    expect(fileStats.ino).not.toBe(existingStats.ino);
    expect(fileStats.mode % 0o1000).toBe(0o600);
    expect(configHomeStats.mode % 0o1000).toBe(0o755);
  });

  test('creates a missing nested XDG config home with private directory modes', async () => {
    const existingParent = join(root, 'existing');
    configHome = join(existingParent, 'missing', 'nested', 'xdg');
    await mkdir(existingParent, { mode: 0o755 });

    const written = await writeUserConfig(
      'wayfinder',
      { endpoint: 'private' },
      { env: { XDG_CONFIG_HOME: configHome }, homeDir }
    );

    expect(written.isOk()).toBe(true);
    expect(await permissions(existingParent)).toBe(0o755);
    for (const directory of [
      join(existingParent, 'missing'),
      join(existingParent, 'missing', 'nested'),
      configHome,
      join(configHome, 'wayfinder'),
    ]) {
      expect(await permissions(directory)).toBe(0o700);
    }
    expect(await permissions(written.unwrap())).toBe(0o600);
  });

  test('trusts symlinked XDG and fallback config-home anchors', async () => {
    const managedXdg = join(root, 'managed-xdg');
    await mkdir(join(managedXdg, 'wayfinder'), { recursive: true });
    await writeFile(
      join(managedXdg, 'wayfinder', 'config.json'),
      JSON.stringify({ endpoint: 'managed-xdg' })
    );
    await symlink(managedXdg, configHome);

    const fromXdg = await resolveUserConfig('wayfinder', schema, {
      env: { XDG_CONFIG_HOME: configHome },
      homeDir,
    });
    expect(fromXdg.unwrap().endpoint).toBe('managed-xdg');
    const xdgWrite = await writeUserConfig(
      'wayfinder',
      { endpoint: 'updated-xdg' },
      { env: { XDG_CONFIG_HOME: configHome }, homeDir }
    );
    expect(xdgWrite.isOk()).toBe(true);
    const configHomeStats = await lstat(configHome);
    expect(configHomeStats.isSymbolicLink()).toBe(true);
    expect(
      JSON.parse(
        await readFile(join(managedXdg, 'wayfinder', 'config.json'), 'utf8')
      )
    ).toEqual({ endpoint: 'updated-xdg' });

    const managedFallback = join(root, 'managed-fallback');
    await mkdir(join(managedFallback, 'wayfinder'), { recursive: true });
    await writeFile(
      join(managedFallback, 'wayfinder', 'config.json'),
      JSON.stringify({ endpoint: 'managed-fallback' })
    );
    await symlink(managedFallback, join(homeDir, '.config'));

    const fromFallback = await resolveUserConfig('wayfinder', schema, {
      env: {},
      homeDir,
    });
    expect(fromFallback.unwrap().endpoint).toBe('managed-fallback');
  });

  test.each([
    { serialized: null, type: 'null' },
    { serialized: undefined, type: 'undefined' },
  ])(
    'preserves the existing file when toJSON returns $type',
    async ({ serialized }) => {
      const appDirectory = join(configHome, 'wayfinder');
      const path = join(appDirectory, 'config.json');
      const original = '{"endpoint":"original"}\n';
      await mkdir(appDirectory, { recursive: true });
      await writeFile(path, original);
      const originalStats = await lstat(path);

      const written = await writeUserConfig(
        'wayfinder',
        { toJSON: () => serialized },
        { env: { XDG_CONFIG_HOME: configHome }, homeDir }
      );

      expect(written.isErr()).toBe(true);
      expect(written.error.message).toContain('JSON object');
      expect(await readFile(path, 'utf8')).toBe(original);
      const finalStats = await lstat(path);
      expect(finalStats.ino).toBe(originalStats.ino);
    }
  );

  test.each([
    { value: null },
    { value: [] },
    { value: 'invalid' },
    { value: 42 },
    { value: true },
  ])('rejects non-object user config JSON: %p', async ({ value }) => {
    const path = userConfigPath('wayfinder', {
      env: { XDG_CONFIG_HOME: configHome },
      homeDir,
    });
    await mkdir(join(configHome, 'wayfinder'), { recursive: true });
    await writeFile(path, JSON.stringify(value));

    const resolved = await resolveUserConfig('wayfinder', schema, {
      env: { XDG_CONFIG_HOME: configHome },
      homeDir,
    });

    expect(resolved.isErr()).toBe(true);
    expect(resolved.error.message).toContain('JSON object');
  });

  test('classifies malformed JSON without exposing config contents', async () => {
    const path = userConfigPath('wayfinder', {
      env: { XDG_CONFIG_HOME: configHome },
      homeDir,
    });
    await mkdir(join(configHome, 'wayfinder'), { recursive: true });
    await writeFile(path, '{"apiToken":"do-not-leak",');

    const resolved = await resolveUserConfig('wayfinder', schema, {
      env: { XDG_CONFIG_HOME: configHome },
      homeDir,
    });

    expect(resolved.error).toBeInstanceOf(ValidationError);
    expect(resolved.error.context).toEqual({ path });
    expect(resolved.error.cause).toBeInstanceOf(SyntaxError);
    expect(resolved.error.message).not.toContain('apiToken');
    expect(resolved.error.message).not.toContain('do-not-leak');
    expect(JSON.stringify(resolved.error.context)).not.toContain('do-not-leak');
  });

  test('classifies serialization failures and preserves TrailsError values', async () => {
    const path = userConfigPath('wayfinder', {
      env: { XDG_CONFIG_HOME: configHome },
      homeDir,
    });
    const unserializable = await writeUserConfig(
      'wayfinder',
      { value: 1n },
      { env: { XDG_CONFIG_HOME: configHome }, homeDir }
    );

    expect(unserializable.error).toBeInstanceOf(ValidationError);
    expect(unserializable.error.context).toEqual({ path });
    expect(unserializable.error.cause).toBeInstanceOf(TypeError);

    const existing = new PermissionError('Keep this error', {
      context: { source: 'test' },
    });
    const preserved = await writeUserConfig(
      'wayfinder',
      {
        toJSON: () => {
          throw existing;
        },
      },
      { env: { XDG_CONFIG_HOME: configHome }, homeDir }
    );
    expect(preserved.error).toBe(existing);

    const readError = new PermissionError('Keep this read error', {
      context: { source: 'schema' },
    });
    const throwingSchema = z.unknown().transform(() => {
      throw readError;
    });
    const resolved = await resolveUserConfig('wayfinder', throwingSchema, {
      env: { XDG_CONFIG_HOME: configHome },
      homeDir,
    });
    expect(resolved.error).toBe(readError);
  });

  test('classifies read and write permission failures', async () => {
    const appDirectory = join(configHome, 'wayfinder');
    const path = join(appDirectory, 'config.json');
    await mkdir(appDirectory, { recursive: true });
    await writeFile(path, '{}');
    await chmod(path, 0o000);

    let readResult;
    try {
      readResult = await resolveUserConfig('wayfinder', schema, {
        env: { XDG_CONFIG_HOME: configHome },
        homeDir,
      });
    } finally {
      await chmod(path, 0o600);
    }
    expect(readResult.error).toBeInstanceOf(PermissionError);
    expect(readResult.error.context).toEqual({ path });
    expect(readResult.error.cause).toBeInstanceOf(Error);

    await chmod(appDirectory, 0o500);
    let writeResult;
    try {
      writeResult = await writeUserConfig(
        'wayfinder',
        { endpoint: 'updated' },
        { env: { XDG_CONFIG_HOME: configHome }, homeDir }
      );
    } finally {
      await chmod(appDirectory, 0o700);
    }
    expect(writeResult.error).toBeInstanceOf(PermissionError);
    expect(writeResult.error.context).toEqual({ path });
    expect(writeResult.error.cause).toBeInstanceOf(Error);
  });

  test('classifies other filesystem failures as internal errors', async () => {
    const path = join(configHome, 'wayfinder', 'config.json');
    await writeFile(configHome, 'not a directory');
    const options = { env: { XDG_CONFIG_HOME: configHome }, homeDir };

    const readResult = await resolveUserConfig('wayfinder', schema, options);
    expect(readResult.error).toBeInstanceOf(InternalError);
    expect(readResult.error.context).toEqual({ path });
    expect(readResult.error.cause).toBeInstanceOf(Error);

    const writeResult = await writeUserConfig(
      'wayfinder',
      { endpoint: 'updated' },
      options
    );
    expect(writeResult.error).toBeInstanceOf(InternalError);
    expect(writeResult.error.context).toEqual({ path });
    expect(writeResult.error.cause).toBeInstanceOf(Error);
  });

  test('refuses directory and FIFO config leaves', async () => {
    const appDirectory = join(configHome, 'wayfinder');
    const target = join(appDirectory, 'config.json');
    await mkdir(target, { recursive: true });

    const directoryResult = await resolveUserConfig('wayfinder', schema, {
      env: { XDG_CONFIG_HOME: configHome },
      homeDir,
    });
    expect(directoryResult.isErr()).toBe(true);
    expect(directoryResult.error.message).toContain('regular file');

    await rm(target, { recursive: true });
    const mkfifo = Bun.spawn(['mkfifo', target]);
    expect(await mkfifo.exited).toBe(0);

    const fifoResult = await writeUserConfig(
      'wayfinder',
      { endpoint: 'private' },
      { env: { XDG_CONFIG_HOME: configHome }, homeDir }
    );
    expect(fifoResult.isErr()).toBe(true);
    expect(fifoResult.error.message).toContain('regular file');
  });

  test('refuses symlinked target files and parent paths', async () => {
    const outside = join(root, 'outside');
    await mkdir(outside);
    await mkdir(configHome);
    await symlink(outside, join(configHome, 'wayfinder'));

    const parentResult = await writeUserConfig(
      'wayfinder',
      { endpoint: 'private' },
      { env: { XDG_CONFIG_HOME: configHome }, homeDir }
    );
    expect(parentResult.isErr()).toBe(true);
    expect(parentResult.error.message).toContain('symbolic link');

    await rm(join(configHome, 'wayfinder'));
    await mkdir(join(configHome, 'wayfinder'));
    const target = join(configHome, 'wayfinder', 'config.json');
    const outsideFile = join(outside, 'config.json');
    await writeFile(outsideFile, '{}');
    await symlink(outsideFile, target);

    const targetResult = await writeUserConfig(
      'wayfinder',
      { endpoint: 'private' },
      { env: { XDG_CONFIG_HOME: configHome }, homeDir }
    );
    expect(targetResult.isErr()).toBe(true);
    expect(targetResult.error.message).toContain('symbolic link');
  });
});
