import { mkdir, readdir, realpath, rm, symlink } from 'node:fs/promises';
import { join } from 'node:path';

import { testTempDir } from '@ontrails/test-support';
import { beforeEach, describe, expect, test } from 'bun:test';

import {
  checkClaudePlugins,
  checkCodexAgents,
  formatHostFinding,
} from '../check-agent-hosts.js';
import type { HostRunner } from '../check-agent-hosts.js';

let root: string;

beforeEach(async () => {
  root = testTempDir('trails-agent-hosts-test-');
  await mkdir(join(root, '.codex/agents'), { recursive: true });
  await Promise.all([
    Bun.write(join(root, '.codex/agents/scout.toml'), 'name = "scout"\n'),
    Bun.write(
      join(root, 'skillset.lock'),
      JSON.stringify({
        items: [
          {
            files: ['.codex/agents/scout.toml'],
            sourcePath: '.skillset/agents/scout.md',
          },
        ],
      })
    ),
    Bun.write(
      join(root, '.claude-plugin/marketplace.json'),
      JSON.stringify({ plugins: [{ name: 'kit', source: './kit' }] })
    ),
    Bun.write(
      join(root, 'kit/skillset.lock'),
      JSON.stringify({
        items: [
          {
            files: ['hooks/hooks.json'],
            sourcePath: '.skillset/plugins/kit/_claude/hooks/hooks.json',
          },
        ],
      })
    ),
  ]);
});

const refusal = (file: string) =>
  `ERROR codex_app_server: Ignoring malformed agent role definition: failed to deserialize agent role file at /tmp/project/.codex/agents/${file}: unknown field \`metadata\`\n`;

/** Answers as the pinned Codex release does. */
const codex =
  (loaded: readonly string[], refused: readonly string[]): HostRunner =>
  (_package, [command]) =>
    Promise.resolve({
      exitCode: 0,
      stderr: command === 'app-server' ? refused.map(refusal).join('') : '',
      stdout:
        command === 'debug'
          ? JSON.stringify({
              roles: `Available roles:${loaded.map((name) => `\n${name}: {`).join('')}`,
            })
          : '',
    });

describe('checkCodexAgents', () => {
  const canary = 'host-check-canary.toml';

  test('accepts agents that Codex loads', async () => {
    expect(await checkCodexAgents(root, codex(['scout'], [canary]))).toEqual(
      []
    );
  });

  test('names the generated file, the reason and the source of a refused agent', async () => {
    const findings = await checkCodexAgents(
      root,
      codex([], ['scout.toml', canary])
    );
    expect(findings).toHaveLength(1);
    const text = findings.map(formatHostFinding).join('\n');
    expect(text).toContain('.codex/agents/scout.toml: @openai/codex@');
    expect(text).toContain('unknown field `metadata`');
    expect(text).toContain('Fix .skillset/agents/scout.md and run');
  });

  test('reports an agent that is missing without a reason', async () => {
    const [finding] = await checkCodexAgents(root, codex([], [canary]));
    expect(finding?.message).toContain('it gave no reason');
  });

  test('reports a second agent with the same name', async () => {
    await Bun.write(
      join(root, '.codex/agents/tracker.toml'),
      'name = "scout"\n'
    );
    const findings = await checkCodexAgents(root, codex(['scout'], [canary]));
    expect(findings.map(({ path }) => path)).toEqual([
      '.codex/agents/tracker.toml',
    ]);
    expect(findings[0]?.message).toContain(
      'same name as .codex/agents/scout.toml, "scout"'
    );
  });

  test('trusts the resolved folder when the temp folder is a link', async () => {
    const link = join(root, 'linked-tmp');
    await mkdir(join(root, 'real-tmp'));
    await symlink(join(root, 'real-tmp'), link);
    const { TMPDIR } = process.env;
    process.env['TMPDIR'] = link;
    const folders: string[] = [];
    try {
      await checkCodexAgents(root, async (hostPackage, args, options) => {
        folders.push(options.cwd);
        const config = Bun.file(
          join(options.env?.['CODEX_HOME'] ?? '', 'config.toml')
        );
        expect(await config.text()).toContain(
          JSON.stringify(await realpath(options.cwd))
        );
        return codex(['scout'], [canary])(hostPackage, args, options);
      });
    } finally {
      if (TMPDIR === undefined) {
        delete process.env['TMPDIR'];
      } else {
        process.env['TMPDIR'] = TMPDIR;
      }
    }
    expect(folders).toHaveLength(2);
    expect(await readdir(join(root, 'real-tmp'))).toEqual([]);
  });

  test('fails when Codex stops refusing unknown fields', async () => {
    const findings = await checkCodexAgents(
      root,
      codex(['scout', 'host-check-canary'], [])
    );
    expect(findings.map(({ path }) => path)).toEqual([
      'scripts/check-agent-hosts.ts',
    ]);
  });

  test('fails when there is nothing to check', async () => {
    await rm(join(root, '.codex/agents/scout.toml'));
    const findings = await checkCodexAgents(root, codex([], [canary]));
    expect(findings).toEqual([
      { message: 'No generated agents to check.', path: '.codex/agents' },
    ]);
  });
});

describe('checkClaudePlugins', () => {
  const claude =
    (warnings: readonly object[]): HostRunner =>
    () =>
      Promise.resolve({
        exitCode: warnings.length === 0 ? 0 : 1,
        stderr: '',
        stdout: JSON.stringify({
          contents: [
            { errors: [], file: join(root, 'kit/hooks/hooks.json'), warnings },
          ],
          manifest: { errors: [], file: root, warnings: [] },
        }),
      });

  test('accepts plugins without errors or warnings', async () => {
    expect(await checkClaudePlugins(root, claude([]))).toEqual([]);
  });

  test('reports a warning once, with the source of the file', async () => {
    const findings = await checkClaudePlugins(
      root,
      claude([{ message: 'Unquoted path.', path: 'hooks.SessionStart' }])
    );
    expect(findings).toEqual([
      {
        message: 'hooks.SessionStart: Unquoted path.',
        path: 'kit/hooks/hooks.json',
        source: '.skillset/plugins/kit/_claude/hooks/hooks.json',
      },
    ]);
  });

  test('fails when the validator gives no report', async () => {
    const broken: HostRunner = () =>
      Promise.resolve({ exitCode: 1, stderr: 'no network', stdout: '' });
    await expect(checkClaudePlugins(root, broken)).rejects.toThrow(
      'no network'
    );
  });
});
