/**
 * Ask pinned Codex and Claude Code releases to load the generated agents and
 * plugins. Output can match its source exactly and still be refused by the
 * tool that reads it.
 */
import {
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  realpath,
  rm,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative } from 'node:path';

/** The releases that CI checks against. Raise them on purpose. */
export const CODEX_PACKAGE = '@openai/codex@0.180.0';
export const CLAUDE_PACKAGE = '@anthropic-ai/claude-code@2.1.358';

/** Must be refused. If Codex accepts it, the check has stopped checking. */
const CANARY = 'host-check-canary';
const CANARY_TOML = `name = "${CANARY}"
description = "An agent that Codex must refuse."
developer_instructions = "Do nothing."

[metadata]
version = "1"
`;

interface HostRunOptions {
  readonly cwd: string;
  readonly env?: Readonly<Record<string, string>> | undefined;
}

interface HostOutput {
  readonly exitCode: number;
  readonly stderr: string;
  readonly stdout: string;
}

/** Runs one pinned package with arguments. Tests pass a recorded one. */
export type HostRunner = (
  hostPackage: string,
  args: readonly string[],
  options: HostRunOptions
) => Promise<HostOutput>;

export interface HostFinding {
  readonly message: string;
  /** Path of the generated file, relative to the repository. */
  readonly path: string;
  /** The Skillset source it was generated from, when a lock names one. */
  readonly source?: string | undefined;
}

const runHost: HostRunner = async (hostPackage, args, { cwd, env }) => {
  const child = Bun.spawn(['bunx', hostPackage, ...args], {
    cwd,
    env: { ...process.env, NO_COLOR: '1', ...env },
    stderr: 'pipe',
    stdin: 'ignore',
    stdout: 'pipe',
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { exitCode, stderr, stdout };
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const recordsOf = (value: unknown): readonly Record<string, unknown>[] =>
  Array.isArray(value) ? value.filter(isRecord) : [];

/** Map each generated file to its source, as the Skillset locks record it. */
const readSources = async (
  root: string,
  bundles: readonly string[]
): Promise<ReadonlyMap<string, string>> => {
  const sources = new Map<string, string>();
  for (const directory of ['.', ...bundles]) {
    const lock = Bun.file(join(root, directory, 'skillset.lock'));
    const parsed: unknown = (await lock.exists()) ? await lock.json() : {};
    for (const item of recordsOf(isRecord(parsed) ? parsed['items'] : [])) {
      const { files, sourcePath } = item;
      if (Array.isArray(files) && typeof sourcePath === 'string') {
        for (const file of files) {
          sources.set(join(directory, String(file)), sourcePath);
        }
      }
    }
  }
  return sources;
};

const readAgentName = async (path: string): Promise<string> => {
  const parsed: unknown = Bun.TOML.parse(await Bun.file(path).text());
  const name = isRecord(parsed) ? parsed['name'] : undefined;
  return typeof name === 'string' ? name : basename(path, '.toml');
};

/** The reasons Codex logged for refusing an agent file. */
const refusalsOf = (stderr: string, file: string): readonly string[] =>
  Bun.stripANSI(stderr)
    .split('\n')
    .filter((line) => line.includes('agent role'))
    .filter((line) => line.includes(`/${file}`))
    .map((line) => line.slice(line.indexOf(file) + file.length))
    .map((reason) => reason.replace(/^[:\s]+/, ''));

/**
 * Copy the generated agents to a throwaway folder, then ask Codex which of
 * them a new session may start.
 */
export const checkCodexAgents = async (
  root: string,
  run: HostRunner = runHost
): Promise<readonly HostFinding[]> => {
  const generated = join(root, '.codex/agents');
  const entries = await readdir(generated);
  const files = entries.filter((file) => file.endsWith('.toml')).toSorted();
  if (files.length === 0) {
    return [
      { message: 'No generated agents to check.', path: '.codex/agents' },
    ];
  }
  // Codex looks up trust by the resolved path of the folder it runs in.
  const sandbox = await realpath(
    await mkdtemp(join(tmpdir(), 'trails-agent-hosts-'))
  );
  try {
    const project = join(sandbox, 'project');
    const home = join(sandbox, 'codex');
    const agents = join(project, '.codex/agents');
    await Promise.all([
      mkdir(agents, { recursive: true }),
      mkdir(join(project, '.git'), { recursive: true }),
      mkdir(home),
    ]);
    await Promise.all([
      ...files.map((file) =>
        copyFile(join(generated, file), join(agents, file))
      ),
      Bun.write(join(agents, `${CANARY}.toml`), CANARY_TOML),
      // Codex reads a folder's agents only when it is trusted.
      Bun.write(
        join(home, 'config.toml'),
        `[projects.${JSON.stringify(project)}]\ntrust_level = "trusted"\n`
      ),
    ]);
    const options = { cwd: project, env: { CODEX_HOME: home } };
    // The prompt lists the agents Codex loaded. The server logs why it refused
    // the others, and stops because its input is empty.
    const prompt = await run(
      CODEX_PACKAGE,
      ['debug', 'prompt-input', 'check'],
      options
    );
    if (prompt.exitCode !== 0) {
      throw new Error(`${CODEX_PACKAGE} did not start:\n${prompt.stderr}`);
    }
    const server = await run(CODEX_PACKAGE, ['app-server'], options);
    const loaded = (name: string) =>
      prompt.stdout.includes(String.raw`\n${name}: {`);

    const sources = await readSources(root, []);
    const findings: HostFinding[] = [];
    const named = new Map<string, string>();
    for (const file of files) {
      const path = join('.codex/agents', file);
      const name = await readAgentName(join(root, path));
      // Codex offers one agent per name, and its log does not say which file
      // it ignored.
      const other = named.get(name);
      if (other !== undefined) {
        findings.push({
          message: `This agent has the same name as ${other}, "${name}", and ${CODEX_PACKAGE} loads only one of them.`,
          path,
          source: sources.get(path),
        });
        continue;
      }
      named.set(name, path);
      const reasons = refusalsOf(server.stderr, file);
      if (reasons.length === 0 && loaded(name)) {
        continue;
      }
      findings.push({
        message: `${CODEX_PACKAGE} does not load this agent: ${reasons[0] ?? 'it gave no reason'}`,
        path,
        source: sources.get(path),
      });
    }
    if (loaded(CANARY) || refusalsOf(server.stderr, CANARY).length === 0) {
      findings.push({
        message: `${CODEX_PACKAGE} no longer refuses an agent with an unknown field, so this check proves nothing. Update how it reads the answer.`,
        path: 'scripts/check-agent-hosts.ts',
      });
    }
    return findings;
  } finally {
    await rm(sandbox, { force: true, recursive: true });
  }
};

const readBundles = async (root: string): Promise<readonly string[]> => {
  const marketplace: unknown = await Bun.file(
    join(root, '.claude-plugin/marketplace.json')
  ).json();
  return recordsOf(isRecord(marketplace) ? marketplace['plugins'] : []).flatMap(
    ({ source }) => (typeof source === 'string' ? [join(source)] : [])
  );
};

/** The errors and warnings in a `claude plugin validate --json` report. */
const readClaudeReport = (
  stdout: string,
  stderr: string
): readonly { readonly file: string; readonly message: string }[] => {
  let report: unknown;
  try {
    report = JSON.parse(stdout);
  } catch {
    throw new Error(`${CLAUDE_PACKAGE} gave no report:\n${stderr}`);
  }
  if (!isRecord(report)) {
    return [];
  }
  return recordsOf([
    report['manifest'],
    ...recordsOf(report['contents']),
  ]).flatMap(({ errors, file, warnings }) =>
    [...recordsOf(errors), ...recordsOf(warnings)].map((issue) => ({
      file: String(file),
      message: `${String(issue['path'])}: ${String(issue['message'])}`,
    }))
  );
};

/** Validate the marketplace and each plugin it lists. Warnings count too. */
export const checkClaudePlugins = async (
  root: string,
  run: HostRunner = runHost
): Promise<readonly HostFinding[]> => {
  const bundles = await readBundles(root);
  if (bundles.length === 0) {
    return [
      {
        message: 'No generated plugins to check.',
        path: '.claude-plugin/marketplace.json',
      },
    ];
  }
  const sources = await readSources(root, bundles);
  const config = await mkdtemp(join(tmpdir(), 'trails-agent-hosts-'));
  try {
    const findings: HostFinding[] = [];
    // One at a time, because the first call may still download the package.
    for (const target of ['.', ...bundles]) {
      const { exitCode, stderr, stdout } = await run(
        CLAUDE_PACKAGE,
        ['plugin', 'validate', join(root, target), '--strict', '--json'],
        { cwd: root, env: { CLAUDE_CONFIG_DIR: config } }
      );
      const issues = readClaudeReport(stdout, stderr).map(
        ({ file, message }): HostFinding => {
          const path = relative(root, file);
          return { message, path, source: sources.get(path) };
        }
      );
      findings.push(...issues);
      if (exitCode !== 0 && issues.length === 0) {
        findings.push({
          message: `${CLAUDE_PACKAGE} refused it and gave no reason.`,
          path: target,
        });
      }
    }
    // The marketplace report repeats what the plugin reports say.
    return [
      ...new Map(
        findings.map((finding) => [JSON.stringify(finding), finding])
      ).values(),
    ];
  } finally {
    await rm(config, { force: true, recursive: true });
  }
};

export const formatHostFinding = (finding: HostFinding): string =>
  [
    `${finding.path}: ${finding.message}`,
    ...(finding.source === undefined
      ? []
      : [
          `  Fix ${finding.source} and run \`bun run skillset:sync\`. Do not edit the generated file.`,
        ]),
  ].join('\n');

if (import.meta.main) {
  const root = dirname(import.meta.dir);
  const results = await Promise.all([
    checkCodexAgents(root),
    checkClaudePlugins(root),
  ]);
  const findings = results.flat();
  for (const finding of findings) {
    console.error(formatHostFinding(finding));
  }
  if (findings.length > 0) {
    process.exitCode = 1;
  } else {
    console.log(
      `${CODEX_PACKAGE} loads the generated agents, and ${CLAUDE_PACKAGE} accepts the generated plugins.`
    );
  }
}
