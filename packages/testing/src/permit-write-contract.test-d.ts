/**
 * What the permit and write suite has to cover, checked by the compiler.
 *
 * Every field of a trail, every surface, every intent and every reason to
 * refuse a dry run is listed here. A new one fails `bun run typecheck` until
 * somebody decides whether it can change who may run a trail or what it writes.
 *
 * This file lives in src/ (not __tests__/) so it is included in the typecheck
 * pass. `__tests__/dry-run-parity.test.ts` checks that a trail in
 * `__tests__/fixtures/dry-run-parity-app.ts` shows each behavior named here.
 */

import { deriveDryRunSupport } from '@ontrails/core';
import type {
  AnyTrail,
  DryRunBlocker,
  Intent,
  Topo,
  TrailSurfaceName,
} from '@ontrails/core';

type Shows = (trail: AnyTrail, app: Topo) => boolean;

/** Behaviors that need a trail in the app, or why the field needs none. */
type Coverage = Readonly<Record<string, Shows>> | string;

const requiresScopes = (count: (scopes: number) => boolean): Shows => {
  const matches: Shows = ({ permit }) =>
    typeof permit === 'object' && count(permit.scopes.length);
  return matches;
};

const dryRunSource = (trail: AnyTrail, app: Topo) => {
  const support = deriveDryRunSupport(trail, app);
  return support.supported ? support.source : undefined;
};

export const fieldCoverage = {
  activationSources: 'Not reached through these surfaces: a source starts it.',
  allowedSurfaces: 'Decides where a trail is offered, before any call.',
  args: 'Shapes CLI input only.',
  cli: 'Names CLI commands only.',
  composeInput: 'Input that only a composing trail may pass.',
  composes: {
    'composes a trail that needs scopes': ({ composes, permit }) =>
      composes.length > 0 && permit === 'public',
  },
  description: 'Text.',
  detours: { 'recovers through a detour': ({ detours }) => detours.length > 0 },
  dryRun: {
    'declares its own dry run': (trail, app) =>
      dryRunSource(trail, app) === 'declared',
    'derives its dry run': (trail, app) =>
      dryRunSource(trail, app) === 'derived',
  },
  entities: 'Describes data; it grants nothing and writes nothing.',
  examples: 'Read by tests and docs, not by a call.',
  fields: 'Presents input only.',
  fires: { 'fires a signal': ({ fires }) => fires.length > 0 },
  id: 'Names the trail.',
  idempotent: 'A hint to callers. Trails does not act on it.',
  implementation: 'Runs in every case.',
  input: {
    'has a `dryRun` field of its own': ({ input }) =>
      input.safeParse({ dryRun: 1, text: '' }).success === false &&
      input.safeParse({ dryRun: true, text: '' }).success,
  },
  intent: {
    destroys: ({ intent }) => intent === 'destroy',
    reads: ({ intent }) => intent === 'read',
    writes: ({ intent }) => intent === 'write',
  } satisfies Record<`${Intent}s`, Shows>,
  kind: 'Marks a trail.',
  layers: 'Wrap a call after the permit check. Core tests cover the order.',
  marker: 'Derived for older versions.',
  meta: 'Notes for people and tools.',
  on: { 'writes when a signal arrives': ({ on }) => on.length > 0 },
  output: 'Checked after the trail ran.',
  pattern: 'Labels the shape of a trail.',
  permit: {
    'is public': ({ permit }) => permit === 'public',
    'needs one scope': requiresScopes((scopes) => scopes === 1),
    'needs several scopes': requiresScopes((scopes) => scopes > 1),
    'says nothing about permits': ({ permit }) => permit === undefined,
  },
  resources: {
    'writes through a resource': ({ resources }) => resources.length > 0,
  },
  surfaces: 'Decides where a trail is offered, before any call.',
  version: 'Covered with `versions`.',
  versions: { 'keeps an older version': ({ versions }) => Boolean(versions) },
  visibility: {
    'is internal': ({ visibility }) => visibility === 'internal',
  },
} satisfies Record<keyof AnyTrail, Coverage>;

/** Each reason to refuse a dry run, or why the suite does not show it. */
export const blockerCoverage = {
  compose: 'required',
  declined: 'required',
  'no-resources': 'required',
  resource: 'required',
  'unresolved-compose': 'The composed trail is missing, so no surface opens.',
} satisfies Record<DryRunBlocker['kind'], string>;

/** The entry points that run every case, or why a surface has none. */
export const surfaceCoverage = {
  cli: ['CLI'],
  http: ['HTTP'],
  jsonRpc: 'Not covered yet. permit-acceptance.test.ts covers its permits.',
  library: 'Not covered yet.',
  mcp: ['MCP stdio', 'MCP over HTTP'],
  tui: 'Not covered yet.',
} satisfies Record<TrailSurfaceName, readonly string[] | string>;
