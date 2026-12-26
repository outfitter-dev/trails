import { NotFoundError, Result, ValidationError } from '@ontrails/core';
import type { Overlay, Topo } from '@ontrails/core';
import { z } from 'zod';

import {
  deriveQueueTriggers,
  deriveScheduleTriggers,
  deriveWebhookTriggers,
} from './derive.js';
import { deployFactsSchema } from './schema.js';
import type { DeployFacts } from './schema.js';

/**
 * Schema for one thing a deploy check has to say about a fact in the lock.
 *
 * An `error` blocks a deploy. An `info` finding is a true statement worth
 * knowing, such as a resource that only one provider can run.
 *
 * @example
 * ```ts
 * import { deployFindingSchema } from '@ontrails/deploy';
 *
 * const finding = deployFindingSchema.parse({
 *   code: 'binding-missing',
 *   fact: { family: 'resource', id: 'flags' },
 *   message: 'The built Worker has no binding "FLAGS".',
 *   severity: 'error',
 * });
 * ```
 */
export const deployFindingSchema = z.object({
  /** Stable kebab-case code, so tools can match on it. */
  code: z.string().min(1),
  fact: z.object({
    family: z.enum(['endpoint', 'host', 'resource', 'secret', 'trigger']),
    id: z.string(),
  }),
  message: z.string().min(1),
  severity: z.enum(['error', 'info']),
});

/** One thing a deploy check has to say about a fact in the lock. */
export type DeployFinding = z.infer<typeof deployFindingSchema>;

/** The facts a provider checks, both read from the same topo. */
export interface DeployProviderFacts {
  readonly facts: DeployFacts;
  /** The provider's own facts, from its `deploy.<provider>` overlay. */
  readonly providerFacts: unknown;
}

/**
 * Read access to the files a provider's build wrote, relative to the app root.
 *
 * The provider names the paths and the caller owns the file system, so a
 * provider stays testable without one.
 */
export interface DeployOutputReader {
  /** Whether the path is a file, not a directory or absent. */
  readonly isFile: (path: string) => Promise<boolean>;
  /** Names directly under a directory, or an empty list when there is none. */
  readonly list: (path: string) => Promise<readonly string[]>;
  /** File text, or undefined when the file is absent. */
  readonly read: (path: string) => Promise<string | undefined>;
}

/** What a provider learned from its built output. */
export type DeployVerification =
  | {
      readonly findings: readonly DeployFinding[];
      /** The profile the output was built for, when the build recorded one. */
      readonly profile?: string | undefined;
      readonly status: 'verified';
    }
  /** Nothing has been built yet. */
  | { readonly status: 'absent' };

/** Arguments for a provider's engine, without the program name. */
export type DeployEngineArgs = readonly string[];

/**
 * The provider's own command-line tool, which builds and ships the app.
 *
 * The provider only names commands. Whoever runs the deploy owns the process.
 */
export interface DeployProviderEngine {
  /** Program name, as the package installs it. */
  readonly bin: string;
  /** What to install when the program is missing, such as `cf@^1.0.0`. */
  readonly installSpec: string;
  /**
   * The directory that holds everything a build ships, relative to the app
   * root. A change here after the check stops the deploy.
   */
  readonly outputDirectory: string;
  /**
   * A file every build writes, relative to the app root. When a build leaves it
   * untouched, the output is from an earlier build and must not ship.
   */
  readonly outputFile: string;
  readonly signIn: DeployEngineArgs;
  /** Build the app without shipping it. */
  readonly build: (profile: string | undefined) => DeployEngineArgs;
  /** Ship the existing build output. Must not build again. */
  readonly deploy: (profile: string | undefined) => DeployEngineArgs;
}

/**
 * What a deploy provider implements so Trails can check an app against it and
 * ship it.
 *
 * Findings are data. An `err` means the check itself could not be done, for
 * example because the build output has a format the provider does not know.
 */
export interface DeployProvider {
  /** The name after `deploy.` in the lock, such as `cloudflare`. */
  readonly id: string;
  readonly engine: DeployProviderEngine;
  /**
   * Compare what the app needs with what this provider can run.
   *
   * `checkDeployTriggers` calls this with the triggers alone, so judge a
   * trigger without the app's resources, host or secrets.
   */
  readonly checkFacts: (
    input: DeployProviderFacts
  ) => Result<readonly DeployFinding[], Error>;
  /** Compare what the app needs with what the provider's build resolved. */
  readonly verifyOutput: (
    input: DeployProviderFacts & {
      readonly output: DeployOutputReader;
      readonly profile?: string | undefined;
    }
  ) => Promise<Result<DeployVerification, Error>>;
}

/** An overlay that also carries the provider that understands its facts. */
export interface DeployProviderOverlay extends Overlay {
  readonly deployProvider: DeployProvider;
}

const isDeployProviderOverlay = (
  overlay: Overlay
): overlay is DeployProviderOverlay => {
  if (!('deployProvider' in overlay)) {
    return false;
  }
  const provider = overlay.deployProvider;
  return (
    typeof provider === 'object' &&
    provider !== null &&
    'id' in provider &&
    typeof provider.id === 'string' &&
    'checkFacts' in provider &&
    typeof provider.checkFacts === 'function' &&
    'verifyOutput' in provider &&
    typeof provider.verifyOutput === 'function' &&
    overlay.namespace === `deploy.${provider.id}`
  );
};

/** A provider together with the facts it needs. */
export interface ResolvedDeployProvider extends DeployProviderFacts {
  readonly provider: DeployProvider;
}

const selectOverlay = (
  overlays: readonly Overlay[],
  id: string | undefined
): Result<DeployProviderOverlay, NotFoundError | ValidationError> => {
  const available = overlays.filter(isDeployProviderOverlay);
  const names = available.map((overlay) => overlay.deployProvider.id);
  if (id !== undefined) {
    const selected = available.find(
      (overlay) => overlay.deployProvider.id === id
    );
    return selected === undefined
      ? Result.err(
          new NotFoundError(
            `The app has no deploy provider "${id}". ${names.length === 0 ? 'Export its overlay in trailsOverlays, next to the topo.' : `Available: ${names.join(', ')}.`}`,
            { context: { available: names, provider: id } }
          )
        )
      : Result.ok(selected);
  }
  const [only] = available;
  if (only === undefined) {
    return Result.err(
      new NotFoundError(
        'The app has no deploy provider. Export its overlay in trailsOverlays, next to the topo.',
        { context: { available: names } }
      )
    );
  }
  return available.length === 1
    ? Result.ok(only)
    : Result.err(
        new ValidationError(
          `The app has several deploy providers. Name one: ${names.join(', ')}.`,
          { context: { available: names } }
        )
      );
};

const deriveFacts = (
  overlay: Overlay,
  graph: Topo
): Result<unknown, ValidationError> => {
  try {
    return Result.ok(overlay.derive(graph));
  } catch (error) {
    return Result.err(
      new ValidationError(
        `Cannot derive the "${overlay.namespace}" facts: ${error instanceof Error ? error.message : String(error)}`,
        error instanceof Error ? { cause: error } : undefined
      )
    );
  }
};

/**
 * Pick a deploy provider from an app's overlays and derive the facts it needs.
 *
 * Leave out `id` when the app has exactly one provider. Returns a
 * `NotFoundError` that lists the available providers when none matches.
 *
 * @example
 * ```ts
 * import { resolveDeployProvider } from '@ontrails/deploy';
 *
 * const resolved = resolveDeployProvider(app, trailsOverlays, 'cloudflare');
 * const findings = resolved.flatMap(({ provider, ...facts }) =>
 *   provider.checkFacts(facts)
 * );
 * ```
 */
export const resolveDeployProvider = (
  graph: Topo,
  overlays: readonly Overlay[],
  id?: string
): Result<ResolvedDeployProvider, Error> => {
  const selected = selectOverlay(overlays, id);
  if (selected.isErr()) {
    return selected;
  }
  const neutral = overlays.find((overlay) => overlay.namespace === 'deploy');
  if (neutral === undefined) {
    return Result.err(
      new ValidationError(
        'The app does not record its deploy facts. Add createDeployOverlay from @ontrails/deploy to trailsOverlays, then run trails compile.'
      )
    );
  }
  const derived = deriveFacts(neutral, graph);
  if (derived.isErr()) {
    return derived;
  }
  const facts = deployFactsSchema.safeParse(derived.value);
  if (!facts.success) {
    return Result.err(
      new ValidationError('The "deploy" overlay facts are not valid.', {
        cause: facts.error,
      })
    );
  }
  return deriveFacts(selected.value, graph).map((providerFacts) => ({
    facts: facts.data,
    provider: selected.value.deployProvider,
    providerFacts,
  }));
};

/** Something a provider said about one trigger of an app. */
export interface DeployTriggerFinding {
  readonly finding: DeployFinding;
  /** The name after `deploy.` in the lock, such as `cloudflare`. */
  readonly provider: string;
}

/**
 * Ask every deploy provider in an app's overlays which triggers it cannot run.
 *
 * Triggers come from the topo alone, so this works in an app that has not
 * added the neutral `deploy` overlay. Host, resource and secret findings are
 * left out: `resolveDeployProvider` gives a provider the facts to judge those.
 *
 * @example
 * ```ts
 * import { checkDeployTriggers } from '@ontrails/deploy';
 *
 * const findings = checkDeployTriggers(app, trailsOverlays);
 * ```
 */
export const checkDeployTriggers = (
  graph: Topo,
  overlays: readonly Overlay[]
): Result<readonly DeployTriggerFinding[], Error> => {
  const facts: DeployFacts = {
    endpoints: {},
    host: { assets: false, shape: 'fetch' },
    resources: [],
    secrets: [],
    triggers: {
      queues: deriveQueueTriggers(graph),
      schedules: deriveScheduleTriggers(graph),
      webhooks: deriveWebhookTriggers(graph),
    },
  };
  return Result.combine(
    overlays.filter(isDeployProviderOverlay).map((overlay) =>
      deriveFacts(overlay, graph)
        .flatMap((providerFacts) =>
          overlay.deployProvider.checkFacts({ facts, providerFacts })
        )
        .map((findings) =>
          findings
            .filter(({ fact }) => fact.family === 'trigger')
            .map((finding) => ({
              finding,
              provider: overlay.deployProvider.id,
            }))
        )
    )
  ).map((groups) => groups.flat());
};
