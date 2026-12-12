import {
  isDraftId,
  isTrailAvailableForSurface,
  renderLayerInputField,
  ValidationError,
} from '@ontrails/core';
import {
  deriveHttpInputSource,
  deriveHttpMethod,
  deriveHttpPath,
  supportsHttpQueryField,
} from '@ontrails/http';
import { isReservedRpcMethod, RPC_META_PARAM } from '@ontrails/rpc';
import {
  deriveTopoGraphEntryHash,
  deriveTopoGraphHash,
  trailsLockSchema,
} from '@ontrails/topography';
import type { TopoGraphEntry } from '@ontrails/topography';

import type { ClientContract, ClientTrail } from '../types.js';
import { objectFields } from './schema.js';

const safeId = /^[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*$/;

type EntryLayer = NonNullable<TopoGraphEntry['layers']>[number];

interface RenderedLayerField {
  readonly name: string;
  readonly required: boolean;
  readonly schema: unknown;
}

const renderIsolatedLayer = (
  id: string,
  layer: EntryLayer,
  fixedClaims: ReadonlySet<string>
): readonly RenderedLayerField[] => {
  if (!layer.input) {
    return [];
  }
  const fields = objectFields(layer.input, `${id}.layers.${layer.name}`);
  const claimed = new Set(fixedClaims);
  return Object.entries(fields.properties).map(([field, schema]) => ({
    name: renderLayerInputField(layer.name, field, claimed).claimedName,
    required: fields.required.includes(field),
    schema,
  }));
};

const sameScopeGroups = (
  layers: readonly EntryLayer[]
): readonly (readonly EntryLayer[])[] => {
  const groups: EntryLayer[][] = [];
  for (const layer of layers) {
    const current = groups.at(-1);
    if (current?.[0]?.scope === layer.scope) {
      current.push(layer);
    } else {
      groups.push([layer]);
    }
  }
  return groups;
};

const flattenInput = (entry: TopoGraphEntry, rpc: boolean) => {
  const { id, input } = entry;
  if (!input) {
    throw new ValidationError(`Missing ${id}.input`);
  }
  const base = objectFields(input, `${id}.input`);
  const properties = { ...base.properties };
  const required = [...base.required];
  const claimed = new Set(Object.keys(properties));
  // V5 preserves scope order but sorts layers within each scope. Render every
  // same-scope layer against the claims that existed before that scope. If two
  // isolated renderings choose the same wire name, authored attachment order
  // decides which layer receives it and the lock cannot reproduce the host.
  for (const group of sameScopeGroups(entry.layers ?? [])) {
    const occupied = new Set<string>();
    const renderings = group.map((layer) =>
      renderIsolatedLayer(id, layer, claimed)
    );
    for (const fields of renderings) {
      for (const field of fields) {
        if (occupied.has(field.name)) {
          throw new ValidationError(
            `Ambiguous layer field ${id}.input.${field.name}`
          );
        }
        occupied.add(field.name);
      }
    }
    for (const fields of renderings) {
      for (const field of fields) {
        claimed.add(field.name);
        properties[field.name] = field.schema;
        if (field.required) {
          required.push(field.name);
        }
      }
    }
  }
  if (rpc && claimed.has(RPC_META_PARAM)) {
    throw new ValidationError(
      `Reserved RPC field ${id}.input.${RPC_META_PARAM}`
    );
  }
  return { ...input, properties, ...(required.length ? { required } : {}) };
};

const projectEntry = (entry: TopoGraphEntry): ClientTrail | undefined => {
  const { id, description, output, intent = 'write' } = entry;
  const http = isTrailAvailableForSurface(entry, 'http');
  const rpc = isTrailAvailableForSurface(entry, 'jsonRpc');
  if (!(http || rpc)) {
    return;
  }
  if (
    !safeId.test(id) ||
    id === '__proto__' ||
    (rpc && isReservedRpcMethod(id))
  ) {
    throw new ValidationError(`Unsupported remote trail ID ${id}`);
  }
  if (!output) {
    throw new ValidationError(`Missing ${id}.output`);
  }
  const input = flattenInput(entry, rpc);
  const method = deriveHttpMethod(intent);
  const inputSource = deriveHttpInputSource(method);
  if (inputSource === 'webhook') {
    throw new ValidationError(`Unsupported webhook binding for ${id}`);
  }
  if (http && inputSource === 'query') {
    for (const [name, field] of Object.entries(input.properties)) {
      if (!supportsHttpQueryField(field)) {
        throw new ValidationError(
          `Unsupported HTTP query field ${id}.input.${name}`
        );
      }
    }
  }
  return {
    id,
    input,
    intent,
    output,
    ...(description === undefined ? {} : { description }),
    ...(http
      ? { http: { inputSource, method, path: deriveHttpPath('', id) } }
      : {}),
    ...(rpc ? { jsonRpc: true } : {}),
    ...(entry.cli && isTrailAvailableForSurface(entry, 'cli')
      ? { cli: entry.cli }
      : {}),
  };
};

export const projectLock = (source: unknown): ClientContract => {
  const result = trailsLockSchema.safeParse(source);
  if (!result.success) {
    throw new ValidationError('Expected a supported Trails app lock');
  }
  const { topoGraph, scope, topoGraphHash, version } = result.data;
  const { app } = scope;
  if (!app || !topoGraph.library) {
    throw new ValidationError(
      'Expected a single app lock with visibility evidence'
    );
  }
  const aggregate = deriveTopoGraphHash(topoGraph);
  if (aggregate !== topoGraphHash) {
    throw new ValidationError(
      'Invalid lock aggregate. Recompile the app lock.'
    );
  }
  const excluded = new Set(
    topoGraph.library.excluded.map((item) => item.trailId)
  );
  const trails: Record<string, ClientTrail> = {};
  const entries: Record<string, string> = {};
  for (const entry of topoGraph.entries) {
    const { id } = entry;
    if (
      entry.kind !== 'trail' ||
      excluded.has(id) ||
      isDraftId(id) ||
      entry.meta?.['internal'] === true ||
      entry.activationSources?.length
    ) {
      continue;
    }
    if (Object.hasOwn(trails, id)) {
      throw new ValidationError(`Duplicate trail ID ${id}`);
    }
    const trail = projectEntry(entry);
    if (!trail) {
      continue;
    }
    trails[id] = trail;
    entries[id] = deriveTopoGraphEntryHash(entry);
  }
  if (Object.keys(trails).length === 0) {
    throw new ValidationError('The app lock exposes no remote trails');
  }
  return {
    manifest: { app, entries, topoGraphHash: aggregate, version },
    trails,
  };
};
