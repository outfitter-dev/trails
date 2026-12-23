import { AuthError, Result, topo } from '@ontrails/core';
import type { BasePermit, Topo, TrailContextInit } from '@ontrails/core';
import { reconcilePermit } from '@ontrails/permits';

import {
  hasLaunchCredentials,
  reconcileLaunchPermit,
} from './launch-credentials.js';
import type { McpLaunchCredentials } from './launch-credentials.js';
import { requestAdmission } from './request-admission.js';
import type { McpRequestAdmission } from './request-admission.js';
import type { DeriveMcpToolsOptions, McpExtra } from './build.js';

const SEEDED_PERMIT_DIAGNOSTIC =
  '[ontrails:mcp] A createContext permit was discarded. createContext seeds execution context, never identity: a stdio host passes its permit or token in launchCredentials, and a network host verifies callers through resolvePermit (see docs/migration/permit-identity.md).';

let seededPermitDiagnosed = false;

/**
 * The context factory a surface hands to the pipeline.
 *
 * A seeded permit is discarded at runtime (once with a diagnostic) on every
 * posture, so a permit is admitted only through the shared reconciliation and
 * an anonymous caller never inherits host identity. The rest of the seed
 * (logger, extensions, resources) still applies.
 */
export const surfaceContextFactory = (
  options: Pick<DeriveMcpToolsOptions, 'createContext'>
): (() => TrailContextInit | Promise<TrailContextInit>) | undefined => {
  const factory = options.createContext;
  if (factory === undefined) {
    return undefined;
  }
  return async () => {
    const { permit, ...seed } = await factory();
    if (permit !== undefined && !seededPermitDiagnosed) {
      seededPermitDiagnosed = true;
      // The seed's own logger is the app's logging surface; a seed without one
      // still loses the permit, silently.
      seed.logger?.warn(SEEDED_PERMIT_DIAGNOSTIC, {
        code: 'seeded_permit_discarded',
        permitId: permit.id,
      });
    }
    return seed;
  };
};

/** Test seam: forget that the seeded-permit diagnostic was emitted. */
export const resetSeededPermitDiagnostic = (): void => {
  seededPermitDiagnosed = false;
};

const parseBearerAuthorization = (
  authorization: string | undefined
): Result<string | undefined, Error> => {
  if (authorization === undefined || authorization.length === 0) {
    return Result.ok();
  }
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  const token = match?.[1]?.trim();
  if (token === undefined || token.length === 0) {
    return Result.err(
      new AuthError('Malformed MCP authorization; expected Bearer token', {
        context: { code: 'invalid_authorization_header' },
      })
    );
  }
  return Result.ok(token);
};

const MCP_MISSING_VERIFIER_MESSAGE =
  'A bearer credential was presented but this MCP surface has no permit resolver; configure resolvePermit with a verifier.';

/**
 * Reconciliation needs a topo only for asserted kinds (policy and synthetic
 * scopes). MCP request credentials are never asserted, so callers that hold
 * no graph reconcile against an empty one.
 */
let credentialOnlyGraph: Topo | undefined;
const graphFor = (graph: Topo | undefined): Topo => {
  if (graph !== undefined) {
    return graph;
  }
  credentialOnlyGraph ??= topo('mcp-credential-reconciliation');
  return credentialOnlyGraph;
};

/** Correlation id for the reconciliation; MCP requests carry no fire id. */
const fallbackRequestId = (): string => {
  const randomUUID = globalThis.crypto?.randomUUID;
  if (typeof randomUUID === 'function') {
    return `mcp_${randomUUID.call(globalThis.crypto)}`;
  }
  return `mcp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
};

/** Options for {@link resolveMcpPermit}. */
export type ResolveMcpPermitOptions = Pick<
  DeriveMcpToolsOptions,
  'resolvePermit' | 'credentialPosture' | 'launchCredentials' | 'assertedKinds'
> & {
  /** The surface's topo; only asserted kinds read it. */
  readonly graph?: Topo | undefined;
};

/** Reconcile the credentials one request carries; launch fallback is separate. */
const resolveRequestPermit = async (
  options: ResolveMcpPermitOptions,
  extra: Pick<McpExtra, '_meta' | 'authorization' | 'permit'> &
    McpRequestAdmission
): Promise<Result<BasePermit | undefined, Error>> => {
  const admitted = extra[requestAdmission];
  if (admitted !== undefined) {
    return admitted;
  }
  const network = options.credentialPosture === 'network';
  if (extra.permit !== undefined && !network) {
    return Result.ok(extra.permit);
  }
  const token = parseBearerAuthorization(extra.authorization);
  const resolve = options.resolvePermit;
  if (resolve === undefined && token.isErr()) {
    return token;
  }
  // On the host posture an unresolvable bearer is a gateway's business, not
  // a permit candidate: public tools still run and protected ones still meet
  // the permit gate. The network posture refuses it in the reconciliation.
  if (resolve === undefined && !network) {
    return Result.ok();
  }
  const bearerToken = token.isOk() ? token.value : undefined;
  return await reconcilePermit({
    candidates: {
      credential: {
        authorization: extra.authorization,
        bearerToken,
        label: 'A bearer credential',
      },
    },
    graph: graphFor(options.graph),
    missingVerifierMessage: MCP_MISSING_VERIFIER_MESSAGE,
    posture: network ? 'network' : 'in-process',
    requestId: fallbackRequestId(),
    surface: 'mcp',
    verifierName: 'resolvePermit',
    verify:
      resolve === undefined
        ? undefined
        : async () => {
            const resolved = await resolve({
              _meta: extra._meta,
              authorization: extra.authorization,
              bearerToken,
            });
            return resolved.isErr()
              ? resolved
              : Result.ok(resolved.value ?? null);
          },
  });
};

const isExpired = (result: Result<BasePermit | undefined, Error>): boolean =>
  result.isOk() &&
  result.value?.expiresAt !== undefined &&
  result.value.expiresAt <= Date.now();

type LaunchPermit = Promise<Result<BasePermit | undefined, Error>>;

/** One reconciliation configuration: the policy and verifier a surface uses. */
interface LaunchPermitEntry {
  readonly assertedKinds: ResolveMcpPermitOptions['assertedKinds'];
  readonly pending: LaunchPermit;
  readonly resolvePermit: ResolveMcpPermitOptions['resolvePermit'];
}

/**
 * Reconciled launch permits per launch-credential set and graph, one per
 * reconciliation configuration. Keying on the surface's `assertedKinds` and
 * `resolvePermit` keeps two surfaces that share credentials from reusing a
 * permit the other's policy or verifier would not admit, while a surface's
 * tool and resource handlers, which share both, share one permit.
 */
const launchPermits = new WeakMap<
  McpLaunchCredentials,
  WeakMap<Topo, LaunchPermitEntry[]>
>();

const entriesFor = (
  launchCredentials: McpLaunchCredentials,
  graph: Topo
): LaunchPermitEntry[] => {
  let byGraph = launchPermits.get(launchCredentials);
  if (byGraph === undefined) {
    byGraph = new WeakMap();
    launchPermits.set(launchCredentials, byGraph);
  }
  let entries = byGraph.get(graph);
  if (entries === undefined) {
    entries = [];
    byGraph.set(graph, entries);
  }
  return entries;
};

const sameConfiguration = (
  entry: LaunchPermitEntry,
  options: ResolveMcpPermitOptions
): boolean =>
  entry.assertedKinds === options.assertedKinds &&
  entry.resolvePermit === options.resolvePermit;

const forgetLaunchPermit = (
  options: ResolveMcpPermitOptions,
  launchCredentials: McpLaunchCredentials
): void => {
  const entries = entriesFor(launchCredentials, graphFor(options.graph));
  const index = entries.findIndex((entry) => sameConfiguration(entry, options));
  if (index !== -1) {
    entries.splice(index, 1);
  }
};

const launchPermitFor = (
  options: ResolveMcpPermitOptions,
  launchCredentials: McpLaunchCredentials
): LaunchPermit => {
  const graph = graphFor(options.graph);
  const entries = entriesFor(launchCredentials, graph);
  const cached = entries.find((entry) => sameConfiguration(entry, options));
  if (cached !== undefined) {
    return cached.pending;
  }
  const settle = async (): LaunchPermit => {
    let result: Result<BasePermit | undefined, Error>;
    try {
      result = await reconcileLaunchPermit({
        assertedKinds: options.assertedKinds,
        graph,
        launchCredentials,
        resolvePermit: options.resolvePermit,
      });
    } catch (error) {
      result = Result.err(
        new AuthError('Launch credential verification failed', {
          cause: error instanceof Error ? error : new Error(String(error)),
          context: { code: 'launch_verification_failed' },
        })
      );
    }
    // A failed verification may be transient (an unreachable issuer), whether
    // the verifier returned an error or threw; retry it on the next request
    // instead of pinning the session to the failure.
    if (result.isErr()) {
      forgetLaunchPermit(options, launchCredentials);
    }
    return result;
  };
  const pending = settle();
  entries.push({
    assertedKinds: options.assertedKinds,
    pending,
    resolvePermit: options.resolvePermit,
  });
  return pending;
};

/**
 * Resolve one request's untrusted candidates, preserving trusted host permits.
 *
 * Shared seam for MCP invocation and resource adapters. Presented credentials
 * go through `reconcilePermit` from `@ontrails/permits`, the reconciliation
 * the CLI and HTTP surfaces also call, so a verified permit carries
 * `admission: { kind: 'verified', by: 'resolvePermit' }`. The configured
 * resolver owns accepted credential syntax; malformed Bearer is not absence
 * by policy. A credential presented with no resolver is an `AuthError` on the
 * network posture; on the host posture it is not a permit candidate. When the
 * request yields no permit on the host posture, the surface's launch
 * credentials (an inline permit, the development permit, a launch token) are reconciled once
 * on the `in-process` posture and returned instead; that fallback needs
 * `graph`, and an expired launch permit is never admitted. A `createContext`
 * permit is never a candidate. Use network posture for remote callers. This
 * step does not check trail scopes.
 *
 * @example
 * ```ts
 * const result = await resolveMcpPermit(
 *   { credentialPosture: 'network', resolvePermit },
 *   { authorization: request.headers.get('authorization') ?? undefined }
 * );
 * ```
 */
export const resolveMcpPermit = async (
  options: ResolveMcpPermitOptions,
  extra: Pick<McpExtra, '_meta' | 'authorization' | 'permit'> &
    McpRequestAdmission
): Promise<Result<BasePermit | undefined, Error>> => {
  const resolved = await resolveRequestPermit(options, extra);
  if (
    resolved.isErr() ||
    resolved.value !== undefined ||
    options.credentialPosture === 'network' ||
    !hasLaunchCredentials(options.launchCredentials)
  ) {
    return resolved;
  }
  if (options.graph === undefined) {
    // Asserted-kind policy derives from the app's graph; an empty stand-in
    // would admit kinds the real app forbids, so fail closed.
    return Result.err(
      new AuthError('MCP launch credentials need the surface graph', {
        context: { code: 'launch_graph_missing' },
      })
    );
  }
  const launch = await launchPermitFor(options, options.launchCredentials);
  if (!isExpired(launch)) {
    return launch;
  }
  // The cached permit outlived its credential: reconcile the launch
  // credentials again so the resolver decides, instead of admitting it.
  forgetLaunchPermit(options, options.launchCredentials);
  const renewed = await launchPermitFor(options, options.launchCredentials);
  if (!isExpired(renewed)) {
    return renewed;
  }
  // Reconciling again still yields an expired permit (an inline permit past
  // its deadline, or a verifier returning a stale one): never admit it.
  forgetLaunchPermit(options, options.launchCredentials);
  return Result.err(
    new AuthError('The launch permit has expired', {
      context: { code: 'launch_permit_expired' },
    })
  );
};
