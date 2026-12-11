import { describe, expect, test } from 'bun:test';

import { Result, surfaceOverlay, trail, topo } from '@ontrails/core';
import { Command } from 'commander';
import { z } from 'zod';

import { createProgram } from '../surface.js';
import type { surface } from '../surface.js';
import { toCommander } from '../to-commander.js';
import type {
  CreateProgramOptions,
  CustomCommandDefinition,
  HelpGroupsOption,
} from '../index.js';

// oxlint-disable-next-line no-empty-function, require-await -- intentional noop for callback type
const noopResult = async () => {};

const makeApp = () => {
  const greet = trail('greet', {
    description: 'Greet someone',
    implementation: (input: { name: string }) =>
      Result.ok(`Hello, ${input.name}!`),
    input: z.object({ name: z.string() }),
  });
  const deploy = trail('deploy', {
    description: 'Deploy targets',
    implementation: (input: {
      surfaces?: readonly ('cli' | 'mcp' | 'http')[];
      target?: string;
    }) => Result.ok(input),
    input: z.object({
      surfaces: z.array(z.enum(['cli', 'mcp', 'http'])).optional(),
      target: z.string().optional(),
    }),
  });
  const entityShow = trail('entity.show', {
    description: 'Show an entity',
    implementation: (input: { id: string }) => Result.ok({ id: input.id }),
    input: z.object({ id: z.string() }),
  });
  const entityList = trail('entity.list', {
    description: 'List entities',
    implementation: () => Result.ok([]),
    input: z.object({}),
  });
  return topo('hybrid-app', {
    deploy,
    'entity.list': entityList,
    'entity.show': entityShow,
    greet,
  });
};

const renderHelpLines = (help: string): string[] =>
  help.split('\n').map((line) => line.trimEnd());

describe('custom non-trail commands', () => {
  test('registers and dispatches declarative CustomCommandDefinition commands', async () => {
    const app = makeApp();
    const calls: unknown[] = [];

    const serveCmd: CustomCommandDefinition = {
      action: (port: string | undefined, opts: { readonly host?: string }) => {
        calls.push({ host: opts.host, port });
      },
      aliases: ['srv'],
      configure: (cmd) => {
        cmd.option('--host <host>', 'Bind host', '127.0.0.1');
      },
      description: 'Start daemon server',
      name: 'serve [port]',
    };

    const program = createProgram(app, {
      commands: [serveCmd],
      onResult: noopResult,
    });

    await program.parseAsync([
      'node',
      'hybrid-app',
      'serve',
      '8080',
      '--host',
      '0.0.0.0',
    ]);
    expect(calls).toEqual([{ host: '0.0.0.0', port: '8080' }]);

    await program.parseAsync(['node', 'hybrid-app', 'srv', '9090']);
    expect(calls).toEqual([
      { host: '0.0.0.0', port: '8080' },
      { host: '127.0.0.1', port: '9090' },
    ]);
  });

  test('registers pre-built Commander Command instances alongside derived trails', async () => {
    const app = makeApp();
    const received: unknown[] = [];

    const tui = new Command('tui')
      .alias('ui')
      .description('Open interactive terminal UI')
      .argument('[args...]')
      .allowUnknownOption()
      .action((args: string[]) => {
        received.push(args);
      });

    const program = createProgram(app, {
      commands: [tui],
      onResult: noopResult,
    });

    await program.parseAsync(['node', 'hybrid-app', 'tui', 'dashboard']);
    expect(received).toEqual([['dashboard']]);
  });

  test('supports extendProgram hook with derived commands context', async () => {
    const app = makeApp();
    const seenDerivedPaths: string[][] = [];
    let doctorRan = false;

    const program = createProgram(app, {
      extendProgram: (prog, context) => {
        for (const cmd of context.commands) {
          seenDerivedPaths.push([...cmd.path]);
        }
        prog
          .command('doctor')
          .description('Inspect environment health')
          .action(() => {
            doctorRan = true;
          });
      },
      onResult: noopResult,
    });

    await program.parseAsync(['node', 'hybrid-app', 'doctor']);
    expect(doctorRan).toBe(true);
    expect(seenDerivedPaths).toContainEqual(['greet']);
    expect(seenDerivedPaths).toContainEqual(['deploy']);
    expect(seenDerivedPaths).toContainEqual(['entity', 'show']);
  });

  test('validates custom command names and aliases', () => {
    const app = makeApp();

    expect(() =>
      createProgram(app, {
        commands: [{ name: '   ' }],
      })
    ).toThrow(/cannot be empty/i);

    expect(() =>
      createProgram(app, {
        commands: [{ aliases: ['  '], name: 'tui' }],
      })
    ).toThrow(/empty alias/i);

    expect(() =>
      createProgram(app, {
        commands: [{ name: 'greet' }],
      })
    ).toThrow(/already have command/i);
  });

  test('accepts commands, extendProgram, and helpGroups on CreateProgramOptions', () => {
    const opts: Parameters<typeof surface>[1] = {
      commands: [{ name: 'tui' }],
      extendProgram: () => {},
      helpGroups: { 'Interactive:': ['tui'] },
    } satisfies CreateProgramOptions;
    expect(opts.commands).toHaveLength(1);
    expect(opts.helpGroups).toBeDefined();
  });
});

describe('TrailsCommanderProgram.#normalizeArgv() with custom commands', () => {
  test('does not rewrite or reject arguments passed to custom commands or aliases', async () => {
    const captured: string[][] = [];
    const receivedDeploy: unknown[] = [];

    const deploy = trail('deploy', {
      implementation: (input: {
        surfaces?: readonly ('cli' | 'mcp' | 'http')[];
        target?: string;
      }) => {
        receivedDeploy.push(input);
        return Result.ok(input);
      },
      input: z.object({
        surfaces: z.array(z.enum(['cli', 'mcp', 'http'])).optional(),
        target: z.string().optional(),
      }),
    });
    const app = topo('norm-app', { deploy });

    const tui = new Command('tui')
      .alias('ui')
      .allowUnknownOption()
      .allowExcessArguments()
      .action((_opts, command: Command) => {
        captured.push([...command.args]);
      });

    const program = createProgram(app, {
      commands: [tui],
      onResult: noopResult,
    });

    // Positional token matching a trail command + bounded multiselect-looking flags
    // must pass straight through to the custom command untouched.
    await program.parseAsync([
      'node',
      'norm-app',
      'tui',
      'deploy',
      '--surfaces',
      'cli',
      'mcp',
      '--unknown-flag',
      'val',
    ]);
    expect(captured[0]).toEqual([
      'deploy',
      '--surfaces',
      'cli',
      'mcp',
      '--unknown-flag',
      'val',
    ]);

    // Custom command alias is equally recognized.
    await program.parseAsync([
      'node',
      'norm-app',
      'ui',
      'deploy',
      '--surfaces',
      'cli',
      'http',
    ]);
    expect(captured[1]).toEqual(['deploy', '--surfaces', 'cli', 'http']);

    // Derived trail commands still normalize contiguous bounded multiselects.
    await program.parseAsync([
      'node',
      'norm-app',
      'deploy',
      '--surfaces',
      'cli',
      'mcp',
    ]);
    expect(receivedDeploy).toEqual([{ surfaces: ['cli', 'mcp'] }]);
  });

  test('recognizes custom commands after root options and under trail parents', async () => {
    const customCalls: unknown[] = [];
    const trailCalls: unknown[] = [];

    const deploy = trail('deploy', {
      implementation: (input: { surfaces?: readonly ('cli' | 'mcp')[] }) =>
        Result.ok(input),
      input: z.object({
        surfaces: z.array(z.enum(['cli', 'mcp'])).optional(),
      }),
    });
    const completions = trail('completions', {
      implementation: (input: { shells?: readonly ('bash' | 'zsh')[] }) => {
        trailCalls.push(input);
        return Result.ok(input);
      },
      input: z.object({
        shells: z.array(z.enum(['bash', 'zsh'])).optional(),
      }),
    });
    const app = topo('nested-custom', { completions, deploy });

    const program = createProgram(app, {
      commands: [
        {
          action: (_opts: unknown, cmd: Command) => {
            customCalls.push({ kind: 'tui', rawArgs: [...cmd.args] });
          },
          configure: (cmd) => {
            cmd.allowUnknownOption().allowExcessArguments();
          },
          hidden: true,
          name: 'tui',
        },
      ],
      extendProgram: (prog) => {
        prog.option('--profile <name>', 'Active profile');
        const parent = prog.commands.find((c) => c.name() === 'completions');
        parent
          ?.command('install')
          .option('--surfaces <items...>', 'Target surfaces')
          .allowUnknownOption()
          .allowExcessArguments()
          .action((opts: { readonly surfaces?: string[] }, cmd: Command) => {
            customCalls.push({
              kind: 'install',
              rawArgs: [...cmd.args],
              surfaces: opts.surfaces,
            });
          });
      },
      onResult: noopResult,
    });

    // Root option consuming a value before a hidden custom command
    program.parse([
      'node',
      'nested-custom',
      '--profile',
      'dev',
      'tui',
      'completions',
      '--shells',
      'bash',
      'zsh',
    ]);
    expect(customCalls[0]).toEqual({
      kind: 'tui',
      rawArgs: ['completions', '--shells', 'bash', 'zsh'],
    });

    // Custom child command beneath a derived trail command preserves its own args
    await program.parseAsync(
      ['completions', 'install', 'extra', '--surfaces', 'cli', 'mcp'],
      { from: 'user' }
    );
    expect(customCalls[1]).toEqual({
      kind: 'install',
      rawArgs: ['extra'],
      surfaces: ['cli', 'mcp'],
    });

    // Trail command itself still normalizes bounded multiselect flags
    await program.parseAsync(['completions', '--shells', 'bash', 'zsh'], {
      from: 'user',
    });
    expect(trailCalls).toEqual([{ shells: ['bash', 'zsh'] }]);
  });

  test('does not misclassify a trail positional value matching a custom command name', async () => {
    const greetInputs: string[] = [];
    const tuiCalls: string[] = [];

    const greet = trail('greet', {
      implementation: (input: { name: string }) => {
        greetInputs.push(input.name);
        return Result.ok(input.name);
      },
      input: z.object({ name: z.string() }),
    });
    const app = topo('positional-safety', { greet });

    const program = createProgram(app, {
      commands: [
        {
          action: () => {
            tuiCalls.push('tui');
          },
          name: 'tui',
        },
      ],
      onResult: noopResult,
    });

    await program.parseAsync(['node', 'positional-safety', 'greet', 'tui']);
    expect(greetInputs).toEqual(['tui']);
    expect(tuiCalls).toEqual([]);
  });

  test('preserves trail bounded multiselect normalization when a multi-positional trail parent has a custom child', async () => {
    const copyInputs: unknown[] = [];
    const installCalls: unknown[] = [];

    const copy = trail('copy', {
      args: ['src', 'dst'],
      implementation: (input: {
        dst: string;
        modes?: readonly ('fast' | 'safe' | 'install')[];
        src: string;
      }) => {
        copyInputs.push(input);
        return Result.ok(input);
      },
      input: z.object({
        dst: z.string(),
        modes: z.array(z.enum(['fast', 'safe', 'install'])).optional(),
        src: z.string(),
      }),
    });
    const app = topo('multi-positional-custom-child', { copy });

    const program = createProgram(app, {
      extendProgram: (prog) => {
        const parent = prog.commands.find((c) => c.name() === 'copy');
        parent
          ?.command('install')
          .allowUnknownOption()
          .allowExcessArguments()
          .action((_opts: unknown, cmd: Command) => {
            installCalls.push([...cmd.args]);
          });
      },
      onResult: noopResult,
    });

    // Positional operand 'foo' before 'install' must not trigger custom-child skip
    await program.parseAsync([
      'node',
      'multi-positional-custom-child',
      'copy',
      'foo',
      'install',
      '--modes',
      'fast',
      'safe',
    ]);
    expect(copyInputs).toEqual([
      { dst: 'install', modes: ['fast', 'safe'], src: 'foo' },
    ]);
    expect(installCalls).toEqual([]);

    // Bounded multiselect values before custom child dispatch still allow custom dispatch
    await program.parseAsync([
      'node',
      'multi-positional-custom-child',
      'copy',
      '--modes',
      'fast',
      'safe',
      'install',
      '--extra',
      'a',
      'b',
    ]);
    expect(installCalls).toEqual([['--extra', 'a', 'b']]);
  });

  test('preserves arguments for default custom commands registered via extendProgram', async () => {
    const defaultArgs: string[][] = [];
    const configure = trail('configure', {
      implementation: (input: { surfaces?: readonly ('cli' | 'mcp')[] }) =>
        Result.ok(input),
      input: z.object({
        surfaces: z.array(z.enum(['cli', 'mcp'])).optional(),
      }),
    });
    const app = topo('default-custom', { configure });

    const program = createProgram(app, {
      extendProgram: (prog) => {
        const fallback = new Command('run-default')
          .argument('[args...]')
          .allowUnknownOption()
          .action((args: string[]) => {
            defaultArgs.push(args);
          });
        prog.addCommand(fallback, { isDefault: true });
      },
      onResult: noopResult,
    });

    await program.parseAsync([
      'node',
      'default-custom',
      'project',
      'configure',
      '--surfaces',
      'cli',
      'mcp',
    ]);
    expect(defaultArgs).toEqual([
      ['project', 'configure', '--surfaces', 'cli', 'mcp'],
    ]);
  });

  test('preserves trail normalization when a root option value matches a trail name', async () => {
    const receivedDeploy: unknown[] = [];
    const configure = trail('configure', {
      implementation: (input: { surfaces?: readonly ('cli' | 'mcp')[] }) =>
        Result.ok(input),
      input: z.object({
        surfaces: z.array(z.enum(['cli', 'mcp'])).optional(),
      }),
    });
    const deploy = trail('deploy', {
      implementation: (input: { surfaces?: readonly ('cli' | 'mcp')[] }) => {
        receivedDeploy.push(input);
        return Result.ok(input);
      },
      input: z.object({
        surfaces: z.array(z.enum(['cli', 'mcp'])).optional(),
      }),
    });
    const app = topo('root-option-value-safety', { configure, deploy });

    const program = createProgram(app, {
      configureProgram: (prog) => {
        prog.option('--profile <name>', 'Active profile');
      },
      onResult: noopResult,
    });

    await program.parseAsync([
      'node',
      'root-option-value-safety',
      '--profile',
      'configure',
      'deploy',
      '--surfaces',
      'cli',
      'mcp',
    ]);
    expect(receivedDeploy).toEqual([{ surfaces: ['cli', 'mcp'] }]);
    expect(program.opts()['profile']).toBe('configure');
  });

  test('preserves arguments for default custom commands invoked with a leading flag', async () => {
    const defaultCalls: unknown[] = [];
    const configure = trail('configure', {
      implementation: (input: { surfaces?: readonly ('cli' | 'mcp')[] }) =>
        Result.ok(input),
      input: z.object({
        surfaces: z.array(z.enum(['cli', 'mcp'])).optional(),
      }),
    });
    const app = topo('default-custom-flag', { configure });

    const program = createProgram(app, {
      extendProgram: (prog) => {
        const fallback = new Command('run-default')
          .option('--port <port>', 'Listen port')
          .argument('[args...]')
          .allowUnknownOption()
          .action((args: string[], opts: { readonly port?: string }) => {
            defaultCalls.push({ args, port: opts.port });
          });
        prog.addCommand(fallback, { isDefault: true });
      },
      onResult: noopResult,
    });

    await program.parseAsync([
      'node',
      'default-custom-flag',
      '--port',
      '8080',
      'configure',
      '--surfaces',
      'cli',
      'mcp',
    ]);
    expect(defaultCalls).toEqual([
      {
        args: ['configure', '--surfaces', 'cli', 'mcp'],
        port: '8080',
      },
    ]);
  });

  test('preserves Commander this receiver on declarative CustomCommandDefinition actions', async () => {
    const app = makeApp();
    let capturedName: string | undefined;
    let capturedHost: unknown;

    const program = createProgram(app, {
      commands: [
        {
          action(this: Command) {
            capturedName = this.name();
            capturedHost = this.opts()['host'];
          },
          configure: (cmd) => {
            cmd.option('--host <host>', 'Bind host', '127.0.0.1');
          },
          name: 'serve',
        },
      ],
      onResult: noopResult,
    });

    await program.parseAsync(['node', 'hybrid-app', 'serve', '--host', '::1']);
    expect(capturedName).toBe('serve');
    expect(capturedHost).toBe('::1');
  });

  test('accepts duck-typed Command instances from separate Commander copies and supports configureProgram', async () => {
    const app = makeApp();
    let ranPassThrough: unknown;

    // Simulate a Command constructed by another copy of commander (different prototype)
    const externalCommand = new Command('external-tui')
      .description('External TUI')
      .helpGroup('External:');
    const clonedProto = Object.create(
      Object.prototype,
      Object.getOwnPropertyDescriptors(
        Object.getPrototypeOf(externalCommand) as object
      )
    ) as object;
    Object.setPrototypeOf(externalCommand, clonedProto);

    const program = createProgram(app, {
      commands: [
        externalCommand,
        new Command('run')
          .description('Run passthrough')
          .passThroughOptions()
          .option('--flag', 'Parent flag')
          .argument('[args...]')
          .action((args: string[], opts: { readonly flag?: boolean }) => {
            ranPassThrough = { args, flag: opts.flag };
          }),
      ],
      configureProgram: (prog) => {
        prog.enablePositionalOptions();
      },
      helpGroups: [
        { commands: ['external-tui'], heading: 'Interactive:' },
        { commands: ['run'], heading: 'Runtime:' },
      ],
      onResult: noopResult,
    });

    const help = program.helpInformation();
    expect(help).toContain('Interactive:');
    expect(help).toContain('external-tui');
    expect(help.indexOf('Interactive:')).toBeLessThan(help.indexOf('Runtime:'));

    await program.parseAsync(['node', 'hybrid-app', 'run', 'child', '--flag']);
    expect(ranPassThrough).toEqual({
      args: ['child', '--flag'],
      flag: undefined,
    });
  });
});

describe('grouped root --help rendering', () => {
  test('renders named help sections in explicit group order with alphabetical commands inside each group', () => {
    const app = makeApp();
    const program = createProgram(app, {
      commands: [
        { description: 'Start daemon', name: 'up' },
        { description: 'Launch terminal UI', name: 'tui' },
        { description: 'Stop daemon', name: 'down' },
      ],
      helpGroups: Object.fromEntries([
        ['Interactive:', ['tui']],
        ['Daemon:', ['up', 'down', 'deploy']],
      ]),
    });

    const help = program.helpInformation();
    const lines = renderHelpLines(help);

    const interactiveIdx = lines.indexOf('Interactive:');
    const daemonIdx = lines.indexOf('Daemon:');
    const commandsIdx = lines.indexOf('Commands:');

    expect(interactiveIdx).toBeGreaterThan(-1);
    expect(daemonIdx).toBeGreaterThan(interactiveIdx);
    expect(commandsIdx).toBeGreaterThan(daemonIdx);

    // Daemon section preserves alphabetical order: deploy, down, up
    const daemonSection = lines.slice(daemonIdx + 1, commandsIdx).join('\n');
    expect(daemonSection.indexOf('deploy')).toBeLessThan(
      daemonSection.indexOf('down')
    );
    expect(daemonSection.indexOf('down')).toBeLessThan(
      daemonSection.indexOf('up')
    );

    // Ungrouped derived commands (entity, greet) remain alphabetical before help
    const commandsSection = lines.slice(commandsIdx + 1).join('\n');
    expect(commandsSection.indexOf('entity')).toBeLessThan(
      commandsSection.indexOf('greet')
    );
    expect(commandsSection.indexOf('greet')).toBeLessThan(
      commandsSection.indexOf('help [command]')
    );
  });

  test('supports HelpGroupConfig array, trail globs, exact overrides, and overlay commands', () => {
    const search = trail('wayfind.search', {
      description: 'Search trails',
      implementation: () => Result.ok([]),
      input: z.object({}),
    });
    const login = trail('auth.login', {
      description: 'Sign in',
      implementation: () => Result.ok({}),
      input: z.object({}),
    });
    const logout = trail('auth.logout', {
      description: 'Sign out',
      implementation: () => Result.ok({}),
      input: z.object({}),
    });
    const ping = trail('ping', {
      description: 'Ping server',
      implementation: () => Result.ok('pong'),
      input: z.object({}),
    });
    const app = topo('grouped-trails', {
      'auth.login': login,
      'auth.logout': logout,
      ping,
      'wayfind.search': search,
    });

    const helpGroups: HelpGroupsOption = [
      { commands: ['tui'], heading: 'Interactive:' },
      { commands: ['auth.*'], heading: 'Session:' },
      { commands: ['wf', 'wayfind.*'], heading: 'Discovery:' },
      { commands: ['unused'], heading: 'Empty Section:' },
      { commands: [], heading: 'Commands:' },
      { commands: ['doctor', 'help'], heading: 'Diagnostics:' },
    ];

    const program = createProgram(app, {
      commands: [
        { description: 'Open TUI', name: 'tui' },
        { description: 'Run diagnostics', name: 'doctor' },
      ],
      helpGroups,
      overlays: [
        surfaceOverlay({
          cli: {
            login: 'auth.login',
            wf: ['wayfind.*'],
          },
        }),
      ],
    });

    const help = program.helpInformation();
    const lines = renderHelpLines(help);

    const interactiveIdx = lines.indexOf('Interactive:');
    const sessionIdx = lines.indexOf('Session:');
    const discoveryIdx = lines.indexOf('Discovery:');
    const commandsIdx = lines.indexOf('Commands:');
    const diagnosticsIdx = lines.indexOf('Diagnostics:');

    expect(interactiveIdx).toBeGreaterThan(-1);
    expect(sessionIdx).toBeGreaterThan(interactiveIdx);
    expect(discoveryIdx).toBeGreaterThan(sessionIdx);
    expect(commandsIdx).toBeGreaterThan(discoveryIdx);
    expect(diagnosticsIdx).toBeGreaterThan(commandsIdx);
    // Empty sections with no matching commands are omitted
    expect(help).not.toContain('Empty Section:');

    // Session contains auth and login (from auth.*), sorted alphabetically
    const sessionSection = lines.slice(sessionIdx + 1, discoveryIdx).join('\n');
    expect(sessionSection).toContain('auth');
    expect(sessionSection).toContain('login');
    expect(sessionSection.indexOf('auth')).toBeLessThan(
      sessionSection.indexOf('login')
    );

    // Discovery contains wayfind and overlay group wf, sorted alphabetically
    const discoverySection = lines
      .slice(discoveryIdx + 1, commandsIdx)
      .join('\n');
    expect(discoverySection.indexOf('wayfind')).toBeLessThan(
      discoverySection.indexOf('wf')
    );

    // Commands section positioned before Diagnostics contains ungrouped ping
    const commandsSection = lines
      .slice(commandsIdx + 1, diagnosticsIdx)
      .join('\n');
    expect(commandsSection).toContain('ping');
    expect(commandsSection).not.toContain('help [command]');

    // Diagnostics contains doctor and explicitly placed help command
    const diagnosticsSection = lines.slice(diagnosticsIdx + 1).join('\n');
    expect(diagnosticsSection.indexOf('doctor')).toBeLessThan(
      diagnosticsSection.indexOf('help [command]')
    );
  });

  test('supports per-command helpGroup without helpGroups and respects exact name precedence over globs', () => {
    const login = trail('auth.login', {
      description: 'Sign in',
      implementation: () => Result.ok({}),
      input: z.object({}),
    });
    const status = trail('auth.status', {
      description: 'Auth status',
      implementation: () => Result.ok({}),
      input: z.object({}),
    });
    const app = topo('precedence-app', {
      'auth.login': login,
      'auth.status': status,
    });

    // Exact command name 'login' in Shortcuts overrides 'auth.*' glob in Auth
    const program = createProgram(app, {
      commands: [
        {
          description: 'Open TUI',
          helpGroup: 'Interactive:',
          name: 'tui',
        },
      ],
      helpGroups: {
        'Auth:': ['auth.*'],
        'Shortcuts:': ['login'],
      },
      overlays: [surfaceOverlay({ cli: { login: 'auth.login' } })],
    });

    const help = program.helpInformation();
    const lines = renderHelpLines(help);

    const authIdx = lines.indexOf('Auth:');
    const shortcutsIdx = lines.indexOf('Shortcuts:');
    const interactiveIdx = lines.indexOf('Interactive:');
    const commandsIdx = lines.indexOf('Commands:');

    expect(authIdx).toBeGreaterThan(-1);
    expect(shortcutsIdx).toBeGreaterThan(authIdx);
    expect(interactiveIdx).toBeGreaterThan(shortcutsIdx);
    expect(commandsIdx).toBeGreaterThan(interactiveIdx);

    const authSection = lines.slice(authIdx + 1, shortcutsIdx).join('\n');
    expect(authSection).toContain('auth');
    expect(authSection).not.toContain('login');

    const shortcutsSection = lines
      .slice(shortcutsIdx + 1, interactiveIdx)
      .join('\n');
    expect(shortcutsSection).toContain('login');
  });

  test('validates non-empty help group headings', () => {
    const app = makeApp();
    expect(() =>
      createProgram(app, {
        helpGroups: { '   ': ['greet'] },
      })
    ).toThrow(/cannot be empty/i);
  });

  test('preserves exact flat alphabetical root help and subcommand help on purely trail-derived CLIs', () => {
    const zeta = trail('zeta', {
      description: 'Zeta command',
      implementation: () => Result.ok('z'),
      input: z.object({}),
    });
    const alpha = trail('alpha', {
      description: 'Alpha command',
      implementation: () => Result.ok('a'),
      input: z.object({}),
    });
    const nested = trail('group.item', {
      description: 'Group item',
      implementation: (input: { name: string }) => Result.ok(input.name),
      input: z.object({ name: z.string() }),
    });
    const app = topo('pure-trails', {
      alpha,
      'group.item': nested,
      zeta,
    });

    const program = createProgram(app, { name: 'pure-trails' });
    // Purely trail-derived CLIs preserve exact depth-then-name Commander registration order.
    const expectedProgram = new Command('pure-trails');
    expectedProgram
      .command('alpha')
      .description('Alpha command')
      .option('--dry-run', 'Preview');
    expectedProgram
      .command('zeta')
      .description('Zeta command')
      .option('--dry-run', 'Preview');
    expectedProgram.command('group');

    expect(program.helpInformation()).toBe(expectedProgram.helpInformation());

    const groupHelp = program.commands
      .find((cmd) => cmd.name() === 'group')
      ?.helpInformation();
    expect(groupHelp).toContain('item [options]');
    expect(groupHelp).toContain('Commands:');
  });

  test('toCommander also supports commands, extendProgram, and helpGroups directly', async () => {
    const ping = trail('ping', {
      description: 'Ping',
      implementation: () => Result.ok('pong'),
      input: z.object({}),
    });
    let ranCustom = false;
    const program = toCommander(
      [
        {
          args: [],
          description: 'Ping',
          execute: async () => await Result.ok('pong'),
          flags: [],
          intent: 'read',
          path: ['ping'],
          trail: ping,
        },
      ],
      {
        commands: [
          {
            action: () => {
              ranCustom = true;
            },
            description: 'Custom command',
            name: 'custom',
          },
        ],
        extendProgram: (prog) => {
          prog.description('Hybrid direct toCommander program');
        },
        helpGroups: Object.fromEntries([
          ['Custom:', ['custom']],
          ['Built-in:', ['ping']],
        ]),
        name: 'direct-app',
      }
    );

    const help = program.helpInformation();
    expect(help).toContain('Hybrid direct toCommander program');
    expect(help.indexOf('Custom:')).toBeLessThan(help.indexOf('Built-in:'));

    await program.parseAsync(['node', 'direct-app', 'custom']);
    expect(ranCustom).toBe(true);
  });

  test('sorts addHelpCommand with helpGroup alphabetically without helpGroups config', () => {
    const zebra = trail('zebra', {
      description: 'Zeta command',
      implementation: () => Result.ok('z'),
      input: z.object({}),
    });
    const app = topo('help-sort', { zebra });

    const program = createProgram(app, {
      extendProgram: (prog) => {
        prog.commands
          .find((c) => c.name() === 'zebra')
          ?.helpGroup('Diagnostics:');
        prog.addHelpCommand(new Command('help').helpGroup('Diagnostics:'));
      },
    });

    const help = program.helpInformation();
    const diagIdx = help.indexOf('Diagnostics:');
    expect(diagIdx).toBeGreaterThan(-1);
    const diagSection = help.slice(diagIdx);
    expect(diagSection.indexOf('help')).toBeLessThan(
      diagSection.indexOf('zebra')
    );
  });
});
