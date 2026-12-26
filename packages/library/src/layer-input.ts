import type {
  AttachedTypedLayer,
  Layer,
  Topo,
  Trail,
  TrailVersionReference,
} from '@ontrails/core';
import {
  LAYER_FIELD_RESERVED_NAMES,
  collectAttachedTypedLayers,
  renderLayerFieldName,
  resolveTrailVersion,
  trailDeclaresInputField,
  zodToJsonSchema,
} from '@ontrails/core';
import { z } from 'zod';

type AnyTrail = Trail<unknown, unknown, unknown>;
type MutableLayerShape = Record<string, z.ZodRawShape[string]>;

export interface LibraryLayerFieldRendering {
  readonly claimedName: string;
  readonly routingTarget: string;
}

export interface LibraryLayerInputRendering {
  readonly fields: readonly LibraryLayerFieldRendering[];
  readonly input: z.ZodObject<z.ZodRawShape>;
  readonly layerName: string;
}

export interface LibraryInputRendering {
  readonly input: z.ZodType;
  readonly layers: readonly LibraryLayerInputRendering[];
}

const isJsonObjectSchema = (
  value: unknown
): value is { properties?: Record<string, unknown> } =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isObjectRecord = (
  value: unknown
): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const capitalized = (value: string): string => {
  if (value.length === 0) {
    return value;
  }
  return `${value.charAt(0).toUpperCase()}${value.slice(1)}`;
};

const buildLibraryRenameTarget = (
  layerName: string,
  originalName: string
): string => `${layerName}${capitalized(originalName)}`;

const objectPropertiesFor = (schema: z.ZodType): readonly string[] => {
  const jsonSchema = zodToJsonSchema(schema);
  if (!isJsonObjectSchema(jsonSchema) || jsonSchema.properties === undefined) {
    return [];
  }
  return Object.keys(jsonSchema.properties);
};

/** Property names on a JSON Schema object and on every branch it combines. */
const branchPropertyNames = (schema: unknown): readonly string[] => {
  if (!isObjectRecord(schema)) {
    return [];
  }
  const { properties } = schema;
  return [
    ...(isObjectRecord(properties) ? Object.keys(properties) : []),
    ...['allOf', 'anyOf', 'oneOf'].flatMap((keyword) => {
      const branches = schema[keyword];
      return Array.isArray(branches)
        ? branches.flatMap(branchPropertyNames)
        : [];
    }),
  ];
};

const isJsonObjectInput = (schema: z.ZodType): boolean =>
  isJsonObjectSchema(zodToJsonSchema(schema));

const renderLayerInputFields = (
  attached: AttachedTypedLayer,
  claimedNames: Set<string>,
  layerShape: MutableLayerShape
): LibraryLayerInputRendering => {
  const { layer } = attached;
  if (layer.input === undefined) {
    return { fields: [], input: z.object({}), layerName: layer.name };
  }

  const fields: LibraryLayerFieldRendering[] = [];
  for (const [fieldName, fieldSchema] of Object.entries(layer.input.shape)) {
    const rendering = renderLayerFieldName(
      layer.name,
      fieldName,
      fieldName,
      buildLibraryRenameTarget(layer.name, fieldName),
      claimedNames,
      LAYER_FIELD_RESERVED_NAMES
    );
    fields.push({
      claimedName: rendering.claimedName,
      routingTarget: rendering.routingTarget,
    });
    layerShape[rendering.claimedName] = fieldSchema;
  }

  return { fields, input: layer.input, layerName: layer.name };
};

/** Names the selected version's input takes, which no layer field may use. */
const versionFieldNames = (
  trail: AnyTrail,
  version: TrailVersionReference,
  layerNames: readonly string[]
): readonly string[] => {
  const resolved = resolveTrailVersion(trail, version);
  return [
    ...(resolved.isErr() || resolved.value.current
      ? []
      : branchPropertyNames(zodToJsonSchema(resolved.value.entry.input))),
    // Also finds fields the JSON Schema leaves out, such as recursive ones.
    ...layerNames.filter((name) =>
      trailDeclaresInputField(trail, name, version)
    ),
  ];
};

/**
 * Render a trail's public library input: authored trail input plus any typed
 * layer input fields attached at topo, surface, or trail scope. For a call that
 * selects an older `version`, a layer field that shares a name with that version's
 * input is renamed too.
 */
export const renderLibraryInput = (
  graph: Topo,
  trail: AnyTrail,
  surfaceLayers?: readonly Layer[],
  version?: TrailVersionReference
): LibraryInputRendering => {
  const attachedLayers = collectAttachedTypedLayers(
    graph,
    trail,
    surfaceLayers
  );
  if (attachedLayers.length === 0) {
    return { input: trail.input, layers: [] };
  }

  const trailProperties = objectPropertiesFor(trail.input);
  const layerNames = attachedLayers.flatMap(({ layer }) =>
    Object.keys(layer.input?.shape ?? {}).flatMap((name) => [
      name,
      buildLibraryRenameTarget(layer.name, name),
    ])
  );
  const claimedNames = new Set([
    ...trailProperties,
    ...(version === undefined
      ? []
      : versionFieldNames(trail, version, layerNames)),
  ]);
  if (trailProperties.length === 0 && !isJsonObjectInput(trail.input)) {
    throw new Error(
      `Library layer input rendering requires object input for trail "${trail.id}".`
    );
  }

  const layerShape: MutableLayerShape = {};
  const layers: LibraryLayerInputRendering[] = [];
  for (const attached of attachedLayers) {
    const rendering = renderLayerInputFields(
      attached,
      claimedNames,
      layerShape
    );
    if (rendering.fields.length > 0) {
      layers.push(rendering);
    }
  }

  if (layers.length === 0) {
    return { input: trail.input, layers: [] };
  }

  return {
    input: trail.input.and(z.object(layerShape)),
    layers,
  };
};

/**
 * Keep the properties a copy leaves out readable by name: own non-enumerable
 * ones, and inherited ones such as the getters of a class instance. They stay
 * non-enumerable, and a getter runs only when it is read.
 */
const forwardProperties = (
  target: Record<string, unknown>,
  source: Readonly<Record<string, unknown>>,
  claimedKeys: ReadonlySet<string>
): void => {
  let owner: unknown = source;
  while (isObjectRecord(owner) && owner !== Object.prototype) {
    for (const key of Object.getOwnPropertyNames(owner)) {
      if (!claimedKeys.has(key) && !Object.hasOwn(target, key)) {
        Object.defineProperty(target, key, { get: () => source[key] });
      }
    }
    owner = Object.getPrototypeOf(owner);
  }
};

/**
 * Split a library method input back into trail input plus per-layer runtime
 * input slots using the rendering routing table.
 */
export const partitionLibraryInput = (
  input: unknown,
  renderings: readonly LibraryLayerInputRendering[]
): {
  readonly layerInputs: Record<string, unknown>;
  readonly trailInput: unknown;
} => {
  if (renderings.length === 0 || !isObjectRecord(input)) {
    return { layerInputs: {}, trailInput: input };
  }

  const claimedKeys = new Set<string>();
  const layerInputs: Record<string, unknown> = {};
  for (const rendering of renderings) {
    const layerInput: Record<string, unknown> = {};
    let received = false;
    for (const field of rendering.fields) {
      claimedKeys.add(field.claimedName);
      const value = input[field.claimedName];
      if (value === undefined) {
        continue;
      }
      layerInput[field.routingTarget] = value;
      received = true;
    }
    if (received) {
      layerInputs[rendering.layerName] = layerInput;
      continue;
    }

    // The pipeline parses this slot again, so pass the raw empty input on.
    if (rendering.input.safeParse({}).success) {
      layerInputs[rendering.layerName] = {};
    }
  }

  const trailInput: Record<string, unknown> = {};
  for (const key of Object.keys(input)) {
    if (claimedKeys.has(key)) {
      continue;
    }
    // A getter runs only when validation reads it, as without layers.
    const isGetter =
      Object.getOwnPropertyDescriptor(input, key)?.get !== undefined;
    Object.defineProperty(trailInput, key, {
      configurable: true,
      enumerable: true,
      ...(isGetter
        ? { get: () => input[key] }
        : { value: input[key], writable: true }),
    });
  }
  forwardProperties(trailInput, input, claimedKeys);
  return { layerInputs, trailInput };
};
