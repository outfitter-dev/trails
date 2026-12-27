import {
  defaultOnResult,
  deriveOutputMode,
  devPermitPreset,
  outputModePreset,
  permitPreset,
  tokenPreset,
  tracePreset,
  watchPreset,
} from '@ontrails/cli';
import type { ActionResultContext } from '@ontrails/cli';
import { resolveInputWithClack } from '@ontrails/cli/clack';
import { createProgram } from '@ontrails/commander';
import { app, trailsCliIncludedTrails, trailsOverlays } from './app.js';
import { getRetiredTopoCommandDiagnostic } from './retired-topo-command.js';
import {
  deriveWayfindCliFlags,
  getWayfindVersionFlagDiagnostic,
} from './wayfind-cli-diagnostics.js';
import {
  applyFormattedCheckExitCode,
  tryFormattedCheckOutput,
} from './run-formatted-check.js';
import {
  applyReleaseCheckExitCode,
  tryReleaseCheckOutput,
} from './run-release-check.js';
import { tryRecoverFromRunCollision } from './run-collision.js';
import { tryExampleRunOutput } from './run-example.js';
import { tryExamplesRunOutput } from './run-examples.js';
import { offerNextCommands } from './run-next-commands.js';
import { adaptRunPayload } from './run-payload.js';
import { tryQuietRunOutput } from './run-quiet.js';
import { watchRunCommand } from './run-watch-project.js';
import { applyWardenExitCode, tryWardenOutput } from './run-warden.js';
import { tryWayfindOutlineOutput } from './run-wayfind-outline.js';
import { trailsTextRenderers } from './text-renderers.js';
import {
  resolveWayfindTargetKindsForCli,
  wayfindTrail,
} from './trails/wayfind.js';
import { trailsPackageVersion } from './versions.js';

const printResult = async (ctx: ActionResultContext): Promise<void> => {
  const recovered = await tryRecoverFromRunCollision(ctx, { graph: app });
  const resolvedCtx: ActionResultContext =
    recovered === undefined
      ? ctx
      : {
          ...ctx,
          input: recovered.isOk()
            ? (ctx.trail.input.safeParse(ctx.input).data ?? ctx.input)
            : ctx.input,
          result: recovered,
        };

  applyFormattedCheckExitCode(resolvedCtx);
  applyReleaseCheckExitCode(resolvedCtx);
  applyWardenExitCode(resolvedCtx);
  if (tryExampleRunOutput(resolvedCtx)) {
    return;
  }
  if (tryExamplesRunOutput(resolvedCtx)) {
    return;
  }
  if (await tryQuietRunOutput(resolvedCtx)) {
    return;
  }
  if (
    resolvedCtx.tracing &&
    resolvedCtx.flags['quiet'] !== true &&
    deriveOutputMode(resolvedCtx.flags, resolvedCtx.topoName).mode === 'json'
  ) {
    return defaultOnResult(resolvedCtx);
  }
  if (tryWardenOutput(resolvedCtx)) {
    return;
  }
  if (tryFormattedCheckOutput(resolvedCtx)) {
    return;
  }
  if (tryReleaseCheckOutput(resolvedCtx)) {
    return;
  }
  if (tryWayfindOutlineOutput(resolvedCtx)) {
    return;
  }
  await defaultOnResult(resolvedCtx);
};

const onResult = async (ctx: ActionResultContext): Promise<void> => {
  await printResult(ctx);
  await offerNextCommands(ctx);
};

const wardenValueFlags = new Set([
  '--apps',
  '--config-path',
  '--depth',
  '--drafts',
  '--fail-on',
  '--format',
  '--scope-exclude',
  '--lock',
  '--root-dir',
]);

const normalizeWardenArgv = (argv: readonly string[]): string[] => {
  if (argv[2] !== 'warden') {
    return [...argv];
  }

  const normalized = [...argv];
  let previousFlagConsumesValue = false;
  for (let index = 3; index < normalized.length; index += 1) {
    const arg = normalized[index];
    if (arg === undefined) {
      continue;
    }

    if (previousFlagConsumesValue) {
      previousFlagConsumesValue = false;
      continue;
    }

    if (arg === '-a') {
      normalized[index] = '--apps';
      previousFlagConsumesValue = true;
      continue;
    }

    previousFlagConsumesValue = wardenValueFlags.has(arg);
  }

  return normalized;
};

const runCli = async (): Promise<void> => {
  const retiredTopoCommand = getRetiredTopoCommandDiagnostic(process.argv);
  if (retiredTopoCommand !== null) {
    process.stderr.write(`${retiredTopoCommand.message}\n`);
    process.exitCode = 1;
    return;
  }

  const wayfindVersionDiagnostic = await getWayfindVersionFlagDiagnostic(
    process.argv,
    () => deriveWayfindCliFlags(wayfindTrail.input),
    process.env,
    resolveWayfindTargetKindsForCli
  );
  if (wayfindVersionDiagnostic !== null) {
    process.stderr.write(wayfindVersionDiagnostic.output);
    process.exitCode = wayfindVersionDiagnostic.exitCode;
    return;
  }

  const program = createProgram(app, {
    adaptStructuredInput: adaptRunPayload,
    completions: true,
    description: 'Agent-native, contract-first TypeScript framework',
    include: trailsCliIncludedTrails,
    name: 'trails',
    onResult,
    overlays: trailsOverlays,
    presets: [
      outputModePreset(),
      tracePreset(),
      permitPreset(),
      tokenPreset(),
      devPermitPreset(),
      watchPreset(),
    ],
    resolveInput: resolveInputWithClack,
    schema: true,
    textRenderers: trailsTextRenderers,
    version: trailsPackageVersion,
    watch: watchRunCommand,
  });
  await program.parseAsync(normalizeWardenArgv(process.argv));
};

await runCli();
