import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import {
  mkdirSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { renderCompletionScript } from '@ontrails/cli';
import type { CompletionShell } from '@ontrails/cli';
import { Command } from 'commander';

import {
  attachCompletionsInstallCommand,
  runCompletionsInstall,
} from '../completions-install.js';

const BIN_NAME = 'trail-tool';

const expectedScript = (shell: CompletionShell): string =>
  renderCompletionScript(shell, BIN_NAME).unwrap();

let homeDir: string;

beforeEach(() => {
  homeDir = join(
    tmpdir(),
    `completions-install-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
  );
  mkdirSync(homeDir, { recursive: true });
});

afterEach(() => {
  rmSync(homeDir, { force: true, recursive: true });
});

describe('runCompletionsInstall', () => {
  test.each([
    [
      'bash',
      join('.local', 'share', 'bash-completion', 'completions', BIN_NAME),
    ],
    ['fish', join('.config', 'fish', 'completions', `${BIN_NAME}.fish`)],
    ['zsh', join('.local', 'share', 'zsh', 'site-functions', `_${BIN_NAME}`)],
  ] as const)(
    'writes the %s script to the bin-specific standard path',
    async (shell, relativePath) => {
      const result = await runCompletionsInstall({
        binName: BIN_NAME,
        homeDir,
        shell,
      });

      expect(result.isOk()).toBe(true);
      if (result.isErr()) {
        return;
      }
      const expectedPath = join(homeDir, relativePath);
      expect(result.value).toMatchObject({
        created: true,
        path: expectedPath,
        shell,
      });
      expect(result.value.message).toContain(expectedPath);
      expect(await readFile(expectedPath, 'utf8')).toBe(expectedScript(shell));
      expect(
        readdirSync(dirname(expectedPath)).some((name) => name.endsWith('.tmp'))
      ).toBe(false);
    }
  );

  test.each([
    ['/bin/zsh', 'zsh'],
    ['/usr/local/bin/bash', 'bash'],
    ['/opt/homebrew/bin/fish', 'fish'],
  ] as const)('detects %s as %s', async (shellEnv, shell) => {
    const result = await runCompletionsInstall({
      binName: BIN_NAME,
      homeDir,
      shellEnv,
    });

    expect(result.isOk()).toBe(true);
    if (result.isOk()) {
      expect(result.value.shell).toBe(shell);
    }
  });

  test('explicit shell input overrides shellEnv detection', async () => {
    const result = await runCompletionsInstall({
      binName: BIN_NAME,
      homeDir,
      shell: 'fish',
      shellEnv: '/bin/zsh',
    });

    expect(result.isOk()).toBe(true);
    if (result.isOk()) {
      expect(result.value.shell).toBe('fish');
    }
  });

  test.each(['', '/bin/csh'])(
    'rejects unsupported shellEnv %j',
    async (shellEnv) => {
      const result = await runCompletionsInstall({
        binName: BIN_NAME,
        homeDir,
        shellEnv,
      });

      expect(result.isErr()).toBe(true);
      if (result.isErr()) {
        expect(result.error.name).toBe('ValidationError');
        expect(result.error.message).toMatch(/shell|--shell/i);
      }
    }
  );

  test('rejects an unsupported explicit shell', async () => {
    const result = await runCompletionsInstall({
      binName: BIN_NAME,
      homeDir,
      shell: 'csh',
    });

    expect(result.isErr()).toBe(true);
    if (result.isErr()) {
      expect(result.error.name).toBe('ValidationError');
    }
  });

  test.each(['../escape', 'nested/name', '.hidden', 'name with spaces'])(
    'rejects unsafe bin name %j before writing',
    async (binName) => {
      const result = await runCompletionsInstall({
        binName,
        homeDir,
        shell: 'bash',
      });

      expect(result.isErr()).toBe(true);
      expect(readdirSync(homeDir)).toEqual([]);
    }
  );

  test.each([
    ['bash', 'XDG_DATA_HOME', join('bash-completion', 'completions', BIN_NAME)],
    [
      'fish',
      'XDG_CONFIG_HOME',
      join('fish', 'completions', `${BIN_NAME}.fish`),
    ],
  ] as const)(
    'respects %s completion lookup under %s',
    async (shell, variable, suffix) => {
      const root = join(homeDir, 'custom');
      const result = await runCompletionsInstall({
        binName: BIN_NAME,
        env: { [variable]: root },
        homeDir: join(homeDir, 'home'),
        shell,
      });
      expect(result.unwrap().path).toBe(join(root, suffix));
      expect(await readFile(join(root, suffix), 'utf8')).toBe(
        expectedScript(shell)
      );
    }
  );

  test('uses the first Bash user directory before XDG data home', async () => {
    const root = join(homeDir, 'bash-user');
    const result = await runCompletionsInstall({
      binName: BIN_NAME,
      env: {
        BASH_COMPLETION_USER_DIR: `${root}:${join(homeDir, 'other')}`,
        XDG_DATA_HOME: homeDir,
      },
      homeDir,
      shell: 'bash',
    });
    expect(result.unwrap().path).toBe(join(root, 'completions', BIN_NAME));
    expect(readdirSync(homeDir)).toEqual(['bash-user']);
  });

  test('rejects a relative Bash user directory without writing to the fallback', async () => {
    const result = await runCompletionsInstall({
      binName: BIN_NAME,
      env: { BASH_COMPLETION_USER_DIR: 'relative' },
      homeDir,
      shell: 'bash',
    });
    expect(result.isErr()).toBe(true);
    expect(readdirSync(homeDir)).toEqual([]);
  });

  test('ignores relative XDG paths', async () => {
    const result = await runCompletionsInstall({
      binName: BIN_NAME,
      env: { XDG_CONFIG_HOME: 'relative' },
      homeDir,
      shell: 'fish',
    });
    expect(result.unwrap().path).toBe(
      join(homeDir, '.config', 'fish', 'completions', `${BIN_NAME}.fish`)
    );
  });

  test('concurrent first installs safely share new directories', async () => {
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, index) =>
        runCompletionsInstall({
          binName: `tool-${index}`,
          homeDir,
          shell: 'bash',
        })
      )
    );
    for (const [index, result] of results.entries()) {
      const { path } = result.unwrap();
      expect(await readFile(path, 'utf8')).toBe(
        renderCompletionScript('bash', `tool-${index}`).unwrap()
      );
    }
  });

  test('updates an existing script atomically and reports created=false', async () => {
    const first = await runCompletionsInstall({
      binName: BIN_NAME,
      homeDir,
      shell: 'bash',
    });
    const second = await runCompletionsInstall({
      binName: BIN_NAME,
      homeDir,
      shell: 'bash',
    });

    expect(first.isOk()).toBe(true);
    expect(second.isOk()).toBe(true);
    if (first.isErr() || second.isErr()) {
      return;
    }
    expect(second.value.created).toBe(false);
    expect(second.value.message).toContain('Updated bash');
    expect(second.value.path).toBe(first.value.path);
    expect(await readFile(second.value.path, 'utf8')).toBe(
      expectedScript('bash')
    );
  });

  test('refuses to replace a symlink destination', async () => {
    const target = join(
      homeDir,
      '.local',
      'share',
      'bash-completion',
      'completions',
      BIN_NAME
    );
    const linkedFile = join(homeDir, 'linked-script');
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(linkedFile, 'keep me');
    symlinkSync(linkedFile, target);

    const result = await runCompletionsInstall({
      binName: BIN_NAME,
      homeDir,
      shell: 'bash',
    });

    expect(result.isErr()).toBe(true);
    expect(await readFile(linkedFile, 'utf8')).toBe('keep me');
    expect(
      readdirSync(dirname(target)).some((name) => name.endsWith('.tmp'))
    ).toBe(false);
  });

  test('refuses to replace a non-file destination', async () => {
    const target = join(
      homeDir,
      '.config',
      'fish',
      'completions',
      `${BIN_NAME}.fish`
    );
    mkdirSync(target, { recursive: true });

    const result = await runCompletionsInstall({
      binName: BIN_NAME,
      homeDir,
      shell: 'fish',
    });

    expect(result.isErr()).toBe(true);
    if (result.isErr()) {
      expect(result.error.message).toContain('non-regular');
    }
  });

  test.each([
    ['fish', '.config', join('fish', 'completions', `${BIN_NAME}.fish`)],
    [
      'bash',
      '.local',
      join('share', 'bash-completion', 'completions', BIN_NAME),
    ],
    [
      'zsh',
      join('.local', 'share'),
      join('zsh', 'site-functions', `_${BIN_NAME}`),
    ],
  ] as const)(
    'installs %s through a managed %s directory inside home',
    async (shell, link, suffix) => {
      const managed = join(homeDir, 'dotfiles');
      const linked = join(homeDir, link);
      mkdirSync(managed);
      mkdirSync(dirname(linked), { recursive: true });
      symlinkSync(managed, linked, 'dir');

      const result = await runCompletionsInstall({
        binName: BIN_NAME,
        homeDir,
        shell,
      });
      expect(result.unwrap().path).toBe(join(linked, suffix));
      expect(await readFile(join(managed, suffix), 'utf8')).toBe(
        expectedScript(shell)
      );
    }
  );

  test('rejects a directory link outside home before creating any children', async () => {
    const home = join(homeDir, 'home');
    const outside = join(homeDir, 'home-other');
    mkdirSync(home);
    mkdirSync(outside);
    symlinkSync(outside, join(home, '.local'), 'dir');

    const result = await runCompletionsInstall({
      binName: BIN_NAME,
      homeDir: home,
      shell: 'bash',
    });

    expect(result.isErr()).toBe(true);
    expect(readdirSync(outside)).toEqual([]);
  });

  test('returns Result.err when the home path is not a directory', async () => {
    rmSync(homeDir, { force: true, recursive: true });
    writeFileSync(homeDir, 'not a directory');

    const result = await runCompletionsInstall({
      binName: BIN_NAME,
      homeDir,
      shell: 'bash',
    });

    expect(result.isErr()).toBe(true);
  });
});

describe('attachCompletionsInstallCommand', () => {
  test('attaches install directly below the supplied completions command', () => {
    const program = new Command();
    const parent = program.command('completions');

    attachCompletionsInstallCommand(parent, BIN_NAME);

    const install = parent.commands.find(
      (command) => command.name() === 'install'
    );
    expect(install).toBeDefined();
    expect(install?.description()).toContain(BIN_NAME);
    expect(install?.options.map((option) => option.long)).toContain('--shell');
    expect(program.commands.map((command) => command.name())).toEqual([
      'completions',
    ]);
  });

  test('uses Commander error output and sets the rendered exit code', async () => {
    const previousExitCode = process.exitCode;
    const program = new Command();
    const parent = program.command('completions');
    let stderr = '';
    let stdout = '';
    parent.configureOutput({
      outputError: (message, write) => write(`rendered: ${message}`),
      writeErr: (chunk) => {
        stderr += chunk;
      },
      writeOut: (chunk) => {
        stdout += chunk;
      },
    });
    attachCompletionsInstallCommand(parent, BIN_NAME);

    try {
      process.exitCode = 0;
      await program.parseAsync(
        ['node', BIN_NAME, 'completions', 'install', '--shell', 'csh'],
        { from: 'node' }
      );

      expect(stderr).toMatch(/^rendered: Error: Unsupported shell/);
      expect(stdout).toBe('');
      expect(process.exitCode).toBeGreaterThan(0);
    } finally {
      process.exitCode = previousExitCode ?? 0;
    }
  });
});
