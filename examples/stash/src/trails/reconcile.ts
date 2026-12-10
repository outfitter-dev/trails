/**
 * Maintenance reconcile trail from the store factory.
 *
 * `snippets` is the store's one versioned table, so it is the one that takes
 * reconcile coverage: a versioned upsert that retries once on optimistic
 * concurrency conflicts using last-write-wins.
 *
 * Access is restricted to maintenance callers holding `snippet:admin`, and
 * every write or conflict-recovery path enforces Stash's snippet ownership
 * and secret-visibility rules before touching or returning a row.
 */

import type { TrailContext, NotFoundError } from '@ontrails/core';
import {
  InternalError,
  PermissionError,
  PermitError,
  Result,
  trail,
} from '@ontrails/core';
import { reconcile } from '@ontrails/store/trails';
import type { z } from 'zod';

import type { StashConnection } from '../resources/db.js';
import { db } from '../resources/db.js';
import { stashStoreDefinition } from '../store.js';

import { requireSubject, snippetNotFound } from './shared.js';

const SNIPPET_MAINTENANCE_SCOPE = 'snippet:admin';
const SNIPPET_MAINTENANCE_PERMIT = {
  scopes: [SNIPPET_MAINTENANCE_SCOPE],
} as const;

const baseReconcile = reconcile({
  description:
    'Reconcile a snippet row by versioned upsert (last-write-wins on conflict); requires snippet:admin maintenance scope and ownership',
  permit: SNIPPET_MAINTENANCE_PERMIT,
  resource: db,
  strategy: 'last-write-wins',
  table: stashStoreDefinition.tables.snippets,
});

if (baseReconcile.input === undefined || baseReconcile.output === undefined) {
  throw new InternalError(
    'Store reconcile trail is missing expected input or output schema'
  );
}

const reconcileInputSchema = baseReconcile.input;
const reconcileOutputSchema = baseReconcile.output;
type ReconcileOutput = z.output<typeof reconcileOutputSchema>;

const authorizeSnippetMaintenance = async (
  conn: StashConnection,
  input: { readonly id?: string | undefined; readonly ownerId: string },
  ctx: TrailContext
): Promise<Result<void, NotFoundError | PermissionError | PermitError>> => {
  const subject = requireSubject(ctx);
  if (subject.isErr()) {
    return Result.err(
      subject.error instanceof PermitError
        ? subject.error
        : new PermitError(subject.error.message)
    );
  }

  const heldScopes = ctx.permit?.scopes ?? [];
  if (!heldScopes.includes(SNIPPET_MAINTENANCE_SCOPE)) {
    return Result.err(
      new PermitError(`Missing scopes: ${SNIPPET_MAINTENANCE_SCOPE}`, {
        context: {
          missing: [SNIPPET_MAINTENANCE_SCOPE],
          required: [SNIPPET_MAINTENANCE_SCOPE],
          trailId: 'snippets.reconcile',
        },
      })
    );
  }

  if (input.id !== undefined) {
    const existing = await conn.snippets.get(input.id);
    if (existing === null) {
      return Result.err(snippetNotFound(input.id));
    }
    if (
      existing.visibility === 'secret' &&
      existing.ownerId !== subject.value
    ) {
      return Result.err(snippetNotFound(input.id));
    }
    if (existing.ownerId !== subject.value) {
      return Result.err(
        new PermissionError(`Snippet "${input.id}" belongs to another user`)
      );
    }
  }

  if (input.ownerId !== subject.value) {
    return Result.err(
      new PermissionError(
        `Cannot reconcile snippet owned by "${input.ownerId}" as "${subject.value}"`
      )
    );
  }

  return Result.ok();
};

type ReconcileDetour = (typeof baseReconcile.detours)[number];

const executeBaseReconcile = baseReconcile.implementation;

const guardReconcileDetour = (detour: ReconcileDetour): ReconcileDetour => ({
  ...detour,
  recover: async (attempt, ctx) => {
    const authorized = await authorizeSnippetMaintenance(
      db.from(ctx),
      attempt.input,
      ctx
    );
    if (authorized.isErr()) {
      return authorized;
    }
    return await detour.recover(attempt, ctx);
  },
});

export const reconcileSnippet = trail('snippets.reconcile', {
  description: baseReconcile.description,
  detours: baseReconcile.detours.map(guardReconcileDetour),
  entities: baseReconcile.entities,
  examples: baseReconcile.examples,
  implementation: async (input, ctx) => {
    const authorized = await authorizeSnippetMaintenance(
      db.from(ctx),
      input,
      ctx
    );
    if (authorized.isErr()) {
      return authorized;
    }
    const result: Result<ReconcileOutput, Error> = await executeBaseReconcile(
      input,
      ctx
    );
    return result;
  },
  input: reconcileInputSchema,
  intent: baseReconcile.intent,
  output: reconcileOutputSchema,
  pattern: baseReconcile.pattern,
  permit: SNIPPET_MAINTENANCE_PERMIT,
  resources: [db],
});
