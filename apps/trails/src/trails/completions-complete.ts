/**
 * `completions __complete` internal trail -- dynamic completion suggestions.
 *
 * The static shell scripts emitted by {@link completionsTrail} delegate to this
 * trail at tab-press time. The trail receives the partial argv that the user
 * has typed (after the binary name) and returns newline-delimited suggestions
 * the shell should offer.
 *
 * Today the trail knows about two `run` positions:
 *
 *  - `trails run <prefix>` — return matching trail IDs.
 *  - `trails run example <trail-id> <prefix>` — return matching example names
 *    defined on the resolved trail.
 *
 * The `run example` branch loads the trail's owning app at tab-press time so the
 * suggestions reflect the live trail definition. Unknown trails and no
 * examples naturally collapse to an empty list; recoverable load failures are
 * suppressed here because completion must never surface errors back to the
 * shell mid-keystroke.
 */

import { NotFoundError, Result, isTrailsError, trail } from '@ontrails/core';
import { z } from 'zod';

import {
  renderAppIdCompletions,
  renderTrailExampleCompletions,
  renderTrailIdCompletions,
} from '../completions.js';
import { parseRunArgv, parseSelectionControls } from '../run-argv.js';
import {
  collectCliValueFlags,
  deriveWayfindCliFlags,
} from '../wayfind-cli-diagnostics.js';
import { resolveOperatorProjectContext } from './project-context.js';
import {
  wayfindDiffTrail,
  wayfindFileTrail,
  wayfindPatternTrail,
  wayfindQueryTrail,
  wayfindTrail,
} from './wayfind.js';

const EMPTY_SUGGESTIONS = '';

interface CompleteContext {
  readonly args: readonly string[];
  readonly rawArgs: readonly string[];
  readonly rootDir: string;
  readonly selectedAppId?: string | undefined;
  readonly selectedModulePath?: string | undefined;
}

type CompletionHandler = (ctx: CompleteContext) => Promise<readonly string[]>;

/**
 * Detect whether the user is completing the example-name positional on a
 * `trails run example` invocation.
 *
 * The shell hands us the partial argv with the **last element** as the token
 * being completed. We recognize the `run example <trail-id> <TAB>` shape when:
 *
 *  - the command family is `run example`, and
 *  - a non-flag positional (the trail ID) follows `example`.
 *
 * Returns the trail ID + prefix to complete, or `null` if the cursor is not
 * in an example-name value position.
 */
const detectExampleValueCompletion = (
  args: readonly string[]
): { readonly trailId: string; readonly prefix: string } | null => {
  if (args.length < 3) {
    return null;
  }
  const [subcommand, trailId] = args;
  if (subcommand !== 'example') {
    return null;
  }
  if (trailId === undefined || trailId.startsWith('-')) {
    return null;
  }
  const prefix = args[2] ?? '';
  return { prefix, trailId };
};

/**
 * Handler for the `trails run` subcommand.
 *
 * Two completion positions are recognized:
 *
 *  - `trails run example <trail-id> <prefix>` — return example names defined
 *    on the resolved trail (matching `prefix`, sorted).
 *  - `trails run <prefix>` — return matching trail IDs.
 *
 * Anything else (unknown flag context, a cursor beyond the trail ID, etc.)
 * returns no suggestions so completed positional values are not suggested
 * again.
 */
const completeRunPosition: CompletionHandler = async ({
  args,
  rootDir,
  selectedAppId,
  selectedModulePath,
}) => {
  const exampleContext = detectExampleValueCompletion(args);
  if (exampleContext !== null) {
    const suggestionsResult = await renderTrailExampleCompletions(
      rootDir,
      exampleContext.trailId,
      exampleContext.prefix,
      selectedAppId,
      selectedModulePath
    );
    return suggestionsResult.unwrapOr([]);
  }
  if (args.length !== 1) {
    return [];
  }
  const prefix = args[0] ?? '';
  return await renderTrailIdCompletions(
    rootDir,
    prefix,
    selectedAppId,
    selectedModulePath
  );
};

const renderSuggestions = (suggestions: readonly string[]): string =>
  suggestions.join('\n');

const detectAppValueCompletion = (
  args: readonly string[]
): { readonly inline: boolean; readonly prefix: string } | null => {
  const token = args.at(-1) ?? '';
  const previous = args.at(-2);
  if (previous === '--app') {
    return { inline: false, prefix: token };
  }
  if (token.startsWith('--app=')) {
    return { inline: true, prefix: token.slice('--app='.length) };
  }
  return null;
};

/**
 * Subcommand → handler dispatch table.
 *
 * Keep this a pure lookup so adding a new completion target (`run example`,
 * `--app`, etc.) is a new entry rather than a new branch.
 *
 * @remarks As more handlers grow per-token-shape logic (e.g. distinguishing
 * `--app <TAB>` vs `<trail-id> <TAB>` for the same subcommand), expect this
 * table to evolve into a sub-table of (token-pattern → completion-fn) per
 * subcommand or a small parser yielding a discriminated `CompletionContext`
 * union. Today the single `'run'` entry is small enough that explicit
 * branching inside `completeRunPosition` is cleaner.
 */
const deriveWayfindCompletionContract = (inputSchema: z.ZodType) => {
  const flags = deriveWayfindCliFlags(inputSchema);
  const choicesByFlag = new Map<string, readonly string[]>();
  const flagTokens: string[] = [];
  for (const flag of flags) {
    const longFlag = `--${flag.name}`;
    flagTokens.push(longFlag);
    if (flag.choices !== undefined && flag.choices.length > 0) {
      choicesByFlag.set(longFlag, [...flag.choices].toSorted());
    }
  }
  return {
    choicesByFlag,
    flagTokens: [...new Set(flagTokens)].toSorted(),
  };
};

const wayfindCompletionContract = deriveWayfindCompletionContract(
  wayfindTrail.input
);
const wayfindParentValueFlags = collectCliValueFlags(
  deriveWayfindCliFlags(wayfindTrail.input)
);

const WAYFIND_CHILD_CONTRACTS = new Map([
  ['diff', deriveWayfindCompletionContract(wayfindDiffTrail.input)],
  ['file', deriveWayfindCompletionContract(wayfindFileTrail.input)],
  ['pattern', deriveWayfindCompletionContract(wayfindPatternTrail.input)],
  ['query', deriveWayfindCompletionContract(wayfindQueryTrail.input)],
]);

const selectWayfindCompletionScope = (wayfindArgs: readonly string[]) => {
  const prefixLimit = Math.max(0, wayfindArgs.length - 1);
  for (let index = 0; index < prefixLimit; index += 1) {
    const arg = wayfindArgs[index];
    if (arg === undefined || arg === '--') {
      break;
    }
    if (arg.startsWith('-')) {
      if (
        !arg.includes('=') &&
        wayfindParentValueFlags.has(arg) &&
        index + 1 < prefixLimit
      ) {
        index += 1;
      }
      continue;
    }
    const childContract = WAYFIND_CHILD_CONTRACTS.get(arg);
    if (childContract !== undefined) {
      return {
        commandArgs: wayfindArgs.slice(index + 1),
        contract: childContract,
      };
    }
    break;
  }
  return {
    commandArgs: wayfindArgs,
    contract: wayfindCompletionContract,
  };
};

const completeWayfindTokens = (
  rawArgs: readonly string[]
): readonly string[] => {
  const wayfindArgs = rawArgs.slice(1);
  if (wayfindArgs.length === 0) {
    return [];
  }
  const { commandArgs, contract } = selectWayfindCompletionScope(wayfindArgs);
  const token = commandArgs.at(-1) ?? '';
  const previous = commandArgs.at(-2);
  if (commandArgs.slice(0, -1).includes('--')) {
    return [];
  }
  if (token.startsWith('--') && token.includes('=')) {
    const eqIndex = token.indexOf('=');
    const flag = token.slice(0, eqIndex);
    const prefix = token.slice(eqIndex + 1);
    const choices = contract.choicesByFlag.get(flag);
    return choices === undefined
      ? []
      : choices
          .filter((choice) => choice.startsWith(prefix))
          .map((choice) => `${flag}=${choice}`);
  }
  if (
    previous !== undefined &&
    previous.startsWith('--') &&
    !previous.includes('=') &&
    !token.startsWith('-')
  ) {
    const choices = contract.choicesByFlag.get(previous);
    return choices === undefined
      ? []
      : choices.filter((choice) => choice.startsWith(token));
  }
  if (token.startsWith('-')) {
    return contract.flagTokens.filter((flag) => flag.startsWith(token));
  }
  return [];
};

const completeWayfindPosition: CompletionHandler = async ({ rawArgs }) =>
  completeWayfindTokens(rawArgs);

const SUBCOMMAND_HANDLERS: Readonly<Record<string, CompletionHandler>> = {
  run: completeRunPosition,
  wayfind: completeWayfindPosition,
};

export const completionsCompleteTrail = trail('completions.__complete', {
  description:
    'Internal: emit dynamic completion suggestions for the current partial argv. Invoked by the static shell completion script at tab-press time.',
  examples: [
    {
      description: 'Empty argv yields no suggestions',
      input: { args: [] },
      name: 'Empty args',
    },
  ],
  implementation: async (input, ctx) => {
    const appContext = detectAppValueCompletion(input.args);
    const typedSelection = parseSelectionControls(input.args);
    const parsedRun = parseRunArgv(input.args);
    const selectionRootDir = typedSelection.rootDir ?? input.rootDir;
    const selectedContextInput = appContext === null ? typedSelection : {};
    const context = await resolveOperatorProjectContext(
      {
        ...selectedContextInput,
        ...(selectionRootDir === undefined
          ? {}
          : { rootDir: selectionRootDir }),
      },
      { cwd: ctx.cwd, ignoreNestedProject: appContext !== null }
    );
    if (context.isErr()) {
      const reason = isTrailsError(context.error)
        ? context.error.context?.['reason']
        : undefined;
      if (
        (context.error instanceof NotFoundError ||
          reason === 'outside-project') &&
        appContext === null &&
        typedSelection.app === undefined &&
        selectionRootDir === undefined &&
        input.args[0] === 'wayfind'
      ) {
        return Result.ok(renderSuggestions(completeWayfindTokens(input.args)));
      }
      return context;
    }
    const rootDir = context.value.projectRoot;
    const selectedAppId =
      context.value.selectedExtent === 'configured-app'
        ? context.value.app.id
        : undefined;
    const selectedModulePath =
      context.value.selectedExtent !== 'workspace' &&
      context.value.app.moduleSource === 'module'
        ? context.value.app.modulePath
        : undefined;

    if (appContext !== null) {
      const suggestions = await renderAppIdCompletions(
        rootDir,
        appContext.prefix
      );
      return Result.ok(
        renderSuggestions(
          appContext.inline
            ? suggestions.map((suggestion) => `--app=${suggestion}`)
            : suggestions
        )
      );
    }

    const [subcommand] = input.args;
    if (subcommand === undefined) {
      return Result.ok(EMPTY_SUGGESTIONS);
    }

    const handler = SUBCOMMAND_HANDLERS[subcommand];
    if (handler === undefined) {
      return Result.ok(EMPTY_SUGGESTIONS);
    }

    const suggestions = await handler({
      args: parsedRun.positionals,
      rawArgs: input.args,
      rootDir,
      selectedAppId,
      selectedModulePath,
    });
    return Result.ok(renderSuggestions(suggestions));
  },
  input: z.object({
    args: z
      .array(z.string())
      .readonly()
      .describe(
        'Partial argv after the binary name; the last element is the token being completed'
      ),
    rootDir: z.string().optional().describe('Workspace root directory'),
  }),
  intent: 'read',
  output: z
    .string()
    .describe(
      'Newline-delimited suggestions the shell should offer for the current token'
    ),
});
