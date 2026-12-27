import {
  Result,
  ValidationError,
  basePermitSchema,
  formatZodIssues,
} from '@ontrails/core';
import type { BasePermit } from '@ontrails/core';

import { reconcilePermit } from './reconcile.js';
import type {
  AssertedKindsPolicy,
  PermitCandidates,
  PermitVerifier,
  ReconcilePermitOptions,
} from './reconcile.js';

/**
 * Credentials an in-process (stdio) host read from its own launch:
 * the same vocabulary as the CLI's `--permit`, `--dev-permit` and `--token`.
 *
 * `permit` and `devPermit` are asserted kinds: they are admitted only on the
 * host posture and only when the asserted-kinds policy allows them. `token`
 * is a verified kind: it goes through the host's `resolvePermit`. At most one may be set.
 */
export interface LaunchCredentials {
  /** Inline permit, as `--permit` JSON or an already-parsed permit. */
  readonly permit?: string | BasePermit | undefined;
  /** Synthetic development permit, as `--dev-permit`. */
  readonly devPermit?: boolean | undefined;
  /** Bearer token, as `--token` or a host-chosen environment variable. */
  readonly token?: string | undefined;
}

/** Options for {@link readLaunchCredentials}. */
export interface ReadLaunchCredentialsOptions {
  /** Launch arguments, usually `process.argv.slice(2)`. */
  readonly argv: readonly string[];
  /** Environment to read `tokenEnv` from, usually `process.env`. */
  readonly env?: Readonly<Record<string, string | undefined>> | undefined;
  /** Environment variable holding a token; the host names it, Trails does not. */
  readonly tokenEnv?: string | undefined;
}

// The surface sees `launchCredentials` and not the flag or variable a host read
// them from, so refusals name the option every host sets.
const PERMIT_LABEL = 'launchCredentials.permit';
const DEV_PERMIT_LABEL = 'launchCredentials.devPermit';
const TOKEN_LABEL = 'launchCredentials.token';

const inlinePermitSchema = basePermitSchema.partial({ actors: true });

const parseInlinePermit = (
  raw: string | BasePermit
): Result<BasePermit, ValidationError> => {
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch (error: unknown) {
      const detail = error instanceof Error ? error.message : String(error);
      return Result.err(
        new ValidationError(`${PERMIT_LABEL} is not valid JSON: ${detail}`)
      );
    }
  }
  const validated = inlinePermitSchema.safeParse(parsed);
  if (!validated.success) {
    return Result.err(
      new ValidationError(
        `${PERMIT_LABEL} does not match the permit shape ({ id: string; scopes: string[]; actors?: PermitActor[] }): ${formatZodIssues(validated.error.issues).join('; ')}`
      )
    );
  }
  const { actors, ...permit } = validated.data;
  return Result.ok({ ...permit, actors: actors ?? [] });
};

const flagValue = (
  argv: readonly string[],
  index: number,
  name: string
): Result<
  { readonly next: number; readonly value: string },
  ValidationError
> => {
  const arg = argv[index] ?? '';
  const eq = arg.indexOf('=');
  if (eq !== -1) {
    return Result.ok({ next: index, value: arg.slice(eq + 1) });
  }
  const value = argv[index + 1];
  if (value === undefined || value.startsWith('--')) {
    return Result.err(new ValidationError(`${name} expects a value`));
  }
  return Result.ok({ next: index + 1, value });
};

const flagName = (arg: string): string => {
  const eq = arg.indexOf('=');
  return eq === -1 ? arg : arg.slice(0, eq);
};

interface MutableLaunchCredentials {
  devPermit?: boolean;
  permit?: string;
  token?: string;
}

/**
 * The development permit is a switch: bare or `=true` turns it on, `=false`
 * leaves it off, and any other value is a configuration error rather than a
 * silent grant.
 */
const readDevPermit = (
  arg: string,
  index: number,
  found: MutableLaunchCredentials
): Result<number, ValidationError> => {
  const eq = arg.indexOf('=');
  const value = eq === -1 ? 'true' : arg.slice(eq + 1);
  if (value !== 'true' && value !== 'false') {
    return Result.err(
      new ValidationError(
        'The development permit flag takes no value, or true or false'
      )
    );
  }
  if (value === 'true') {
    found.devPermit = true;
  }
  return Result.ok(index);
};

const readFlag = (
  argv: readonly string[],
  index: number,
  found: MutableLaunchCredentials
): Result<number, ValidationError> => {
  const arg = argv[index] ?? '';
  const name = flagName(arg);
  if (name === '--dev-permit') {
    return readDevPermit(arg, index, found);
  }
  if (name !== '--permit' && name !== '--token') {
    return Result.ok(index);
  }
  const value = flagValue(argv, index, name);
  if (value.isErr()) {
    return value;
  }
  if (name === '--permit') {
    found.permit = value.value.value;
  } else if (value.value.value.length === 0) {
    return Result.err(new ValidationError('--token must not be empty'));
  } else {
    found.token = value.value.value;
  }
  return Result.ok(value.value.next);
};

/**
 * Read the CLI permit vocabulary from a stdio host's own launch.
 *
 * Recognizes `--permit <json>`, `--dev-permit` and `--token <value>` (also in
 * `--flag=value` form; the development permit accepts only `=true` or
 * `=false`) and ignores every other argument. When `tokenEnv` is named and
 * set, its value is the token unless `--token` was given; a named variable
 * that is set but empty is an error. The result
 * feeds `launchCredentials`; mutual exclusion and policy are checked when the
 * surface reconciles them.
 *
 * @example
 * ```ts
 * import { readLaunchCredentials } from '@ontrails/permits';
 * import { surface } from '@ontrails/rpc/stdio';
 *
 * const launchCredentials = readLaunchCredentials({
 *   argv: process.argv.slice(2),
 *   env: process.env,
 *   tokenEnv: 'MYAPP_TOKEN',
 * }).unwrap();
 * await surface(app, { launchCredentials });
 * ```
 */
export const readLaunchCredentials = (
  options: ReadLaunchCredentialsOptions
): Result<LaunchCredentials, ValidationError> => {
  const found: MutableLaunchCredentials = {};
  for (let index = 0; index < options.argv.length; index += 1) {
    const read = readFlag(options.argv, index, found);
    if (read.isErr()) {
      return read;
    }
    index = read.value;
  }
  const envToken =
    options.tokenEnv === undefined
      ? undefined
      : options.env?.[options.tokenEnv];
  if (found.token === undefined && envToken !== undefined) {
    if (envToken.length === 0) {
      return Result.err(
        new ValidationError(
          `The launch token environment variable ${options.tokenEnv} is set but empty`
        )
      );
    }
    found.token = envToken;
  }
  return Result.ok(found);
};

/** Whether any launch credential was supplied. */
export const hasLaunchCredentials = (
  credentials: LaunchCredentials | undefined
): credentials is LaunchCredentials =>
  credentials !== undefined &&
  (credentials.permit !== undefined ||
    credentials.devPermit === true ||
    credentials.token !== undefined);

/** Options for {@link reconcileLaunchPermit}. */
export interface ReconcileLaunchPermitOptions extends Pick<
  ReconcilePermitOptions,
  'graph' | 'surface'
> {
  readonly assertedKinds?: AssertedKindsPolicy | undefined;
  readonly launchCredentials: LaunchCredentials;
  /** Checks a launch token, usually by calling the host's `resolvePermit`. */
  readonly verify?: PermitVerifier | undefined;
}

const launchCandidates = (
  credentials: LaunchCredentials
): Result<PermitCandidates, ValidationError> => {
  let inline: BasePermit | undefined;
  if (credentials.permit !== undefined) {
    const parsed = parseInlinePermit(credentials.permit);
    if (parsed.isErr()) {
      return parsed;
    }
    inline = parsed.value;
  }
  return Result.ok({
    ...(inline === undefined
      ? {}
      : { inline: { label: PERMIT_LABEL, permit: inline } }),
    ...(credentials.token === undefined
      ? {}
      : { credential: { bearerToken: credentials.token, label: TOKEN_LABEL } }),
    ...(credentials.devPermit === true
      ? { synthetic: { label: DEV_PERMIT_LABEL } }
      : {}),
  });
};

const launchRequestId = (surface: string): string => {
  const randomUUID = globalThis.crypto?.randomUUID;
  return typeof randomUUID === 'function'
    ? `${surface}_launch_${randomUUID.call(globalThis.crypto)}`
    : `${surface}_launch_${Date.now().toString(36)}`;
};

/**
 * Reconcile launch credentials into the host's one permit, on the
 * `in-process` posture of the shared reconciliation the CLI also calls.
 *
 * @example
 * ```ts
 * const permit = await reconcileLaunchPermit({
 *   graph,
 *   launchCredentials: { token },
 *   surface: 'mcp',
 *   verify: (input) => resolvePermitFromInput({ ...input, graph }),
 * });
 * ```
 */
export const reconcileLaunchPermit = async (
  options: ReconcileLaunchPermitOptions
): Promise<Result<BasePermit | undefined, Error>> => {
  const candidates = launchCandidates(options.launchCredentials);
  if (candidates.isErr()) {
    return candidates;
  }
  return await reconcilePermit({
    candidates: candidates.value,
    graph: options.graph,
    policy: options.assertedKinds,
    posture: 'in-process',
    requestId: launchRequestId(options.surface),
    surface: options.surface,
    tokenLabel: options.verify === undefined ? undefined : TOKEN_LABEL,
    verifierName: 'resolvePermit',
    verify: options.verify,
  });
};
