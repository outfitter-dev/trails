import type { TrailExample, TrailExampleSignalAssertion } from './trail.js';

/**
 * Whether a trail example came from the trail itself or from a version entry.
 */
export interface StructuredTrailExampleProvenance {
  readonly source: 'trail.examples' | 'trail.versions.examples';
}

/** Where a structured signal example was authored. */
export interface StructuredSignalExampleProvenance {
  readonly source: 'signal.examples';
}

/** Whether a trail example shows a successful result or an expected error. */
export type StructuredTrailExampleKind = 'success' | 'error';

/** A trail example in JSON form, for lock files, tools and clients to read. */
export interface StructuredTrailExample {
  readonly description?: string | undefined;
  readonly error?: string | undefined;
  readonly expected?: unknown | undefined;
  readonly expectedMatch?: unknown | undefined;
  readonly input: unknown;
  readonly kind: StructuredTrailExampleKind;
  readonly name: string;
  readonly provenance: StructuredTrailExampleProvenance;
  readonly signals?:
    | readonly StructuredTrailExampleSignalAssertion[]
    | undefined;
}

/** A signal that a trail example expects to fire, in JSON form. */
export interface StructuredTrailExampleSignalAssertion {
  readonly payload?: unknown | undefined;
  readonly payloadMatch?: unknown | undefined;
  readonly signalId: string;
  readonly times?: number | undefined;
}

/** A signal example payload in JSON form, tagged with its source. */
export interface StructuredSignalExample {
  readonly kind: 'payload';
  readonly payload: unknown;
  readonly provenance: StructuredSignalExampleProvenance;
}

// `Date`, `RegExp`, `Map`, and `Set` are objects (`typeof === 'object'`),
// so they would pass the structural walk and reach `JSON.stringify`, which
// silently coerces them: a `Date` becomes its ISO string, a `RegExp` and
// any `Map`/`Set` become `{}`. Either way the derived shape diverges
// from the example author's declared input. Treat them as non-serializable
// leaves so the example is dropped rather than misrepresented to MCP
// clients.
const isNonJsonLeaf = (value: unknown): boolean => {
  const kind = typeof value;
  if (kind === 'function' || kind === 'symbol' || kind === 'bigint') {
    return true;
  }
  return (
    value instanceof Date ||
    value instanceof RegExp ||
    value instanceof Map ||
    value instanceof Set
  );
};

// `JSON.stringify` silently drops function / symbol property values rather than
// throwing, so we walk the value first and reject any example whose graph
// contains a non-serializable leaf. Without this, an MCP client consuming
// `ontrails/examples` would receive structurally incorrect inputs.
const containsNonSerializableLeaf = (
  value: unknown,
  seen: WeakSet<object>
): boolean => {
  if (isNonJsonLeaf(value)) {
    return true;
  }
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const obj = value as object;
  if (seen.has(obj)) {
    return false;
  }
  seen.add(obj);
  if (Array.isArray(value)) {
    return value.some((entry) => containsNonSerializableLeaf(entry, seen));
  }
  return Object.values(obj).some((entry) =>
    containsNonSerializableLeaf(entry, seen)
  );
};

const toJsonSerializable = (value: unknown): unknown | undefined => {
  if (containsNonSerializableLeaf(value, new WeakSet<object>())) {
    return undefined;
  }
  try {
    const encoded = JSON.stringify(value);
    return encoded === undefined ? undefined : JSON.parse(encoded);
  } catch {
    return undefined;
  }
};

const signalIdFromAssertion = (
  assertion: TrailExampleSignalAssertion
): string | undefined => {
  if (typeof assertion.signal === 'string') {
    return assertion.signal;
  }
  return typeof assertion.signal.id === 'string'
    ? assertion.signal.id
    : undefined;
};

const deriveSignalAssertion = (
  assertion: TrailExampleSignalAssertion
): StructuredTrailExampleSignalAssertion | undefined => {
  const signalId = signalIdFromAssertion(assertion);
  if (signalId === undefined) {
    return undefined;
  }

  const derived: Record<string, unknown> = { signalId };
  if (assertion.payload !== undefined) {
    const payload = toJsonSerializable(assertion.payload);
    if (payload === undefined) {
      return undefined;
    }
    derived['payload'] = payload;
  }
  if (assertion.payloadMatch !== undefined) {
    const payloadMatch = toJsonSerializable(assertion.payloadMatch);
    if (payloadMatch === undefined) {
      return undefined;
    }
    derived['payloadMatch'] = payloadMatch;
  }
  if (assertion.times !== undefined) {
    derived['times'] = assertion.times;
  }
  return Object.freeze(
    derived
  ) as unknown as StructuredTrailExampleSignalAssertion;
};

const deriveSignalAssertions = (
  assertions: readonly TrailExampleSignalAssertion[] | undefined
): readonly StructuredTrailExampleSignalAssertion[] | undefined => {
  if (assertions === undefined) {
    return undefined;
  }
  const derived = assertions.map(deriveSignalAssertion);
  if (derived.some((assertion) => assertion === undefined)) {
    return undefined;
  }
  return Object.freeze(derived as StructuredTrailExampleSignalAssertion[]);
};

const deriveExample = (
  example: TrailExample<unknown, unknown>,
  provenance: StructuredTrailExampleProvenance
): StructuredTrailExample | undefined => {
  const input = toJsonSerializable(example.input);
  if (input === undefined) {
    return undefined;
  }

  const derived: Record<string, unknown> = {
    input,
    kind: example.error === undefined ? 'success' : 'error',
    name: example.name,
    provenance,
  };

  if (example.description !== undefined) {
    derived['description'] = example.description;
  }
  if (example.expected !== undefined) {
    const expected = toJsonSerializable(example.expected);
    if (expected === undefined) {
      return undefined;
    }
    derived['expected'] = expected;
  }
  if (example.expectedMatch !== undefined) {
    const expectedMatch = toJsonSerializable(example.expectedMatch);
    if (expectedMatch === undefined) {
      return undefined;
    }
    derived['expectedMatch'] = expectedMatch;
  }
  if (example.error !== undefined) {
    derived['error'] = example.error;
  }
  if (example.signals !== undefined) {
    const signals = deriveSignalAssertions(example.signals);
    if (signals === undefined) {
      return undefined;
    }
    derived['signals'] = signals;
  }

  return Object.freeze(derived) as unknown as StructuredTrailExample;
};

const deriveSignalExample = (
  payload: unknown
): StructuredSignalExample | undefined => {
  const serializablePayload = toJsonSerializable(payload);
  if (serializablePayload === undefined) {
    return undefined;
  }

  return Object.freeze({
    kind: 'payload',
    payload: serializablePayload,
    provenance: { source: 'signal.examples' },
  } satisfies StructuredSignalExample);
};

/**
 * Derive JSON-safe trail examples from authored examples. Examples that JSON
 * cannot represent are left out, and the result is `undefined` when none
 * remain.
 */
export const deriveStructuredTrailExamples = (
  examples: readonly TrailExample<unknown, unknown>[] | undefined,
  options?: { readonly provenance?: StructuredTrailExampleProvenance }
): readonly StructuredTrailExample[] | undefined => {
  if (examples === undefined || examples.length === 0) {
    return undefined;
  }

  const provenance = options?.provenance ?? { source: 'trail.examples' };
  const derived = examples
    .map((example) => deriveExample(example, provenance))
    .filter(
      (example): example is StructuredTrailExample => example !== undefined
    );

  return derived.length > 0 ? Object.freeze(derived) : undefined;
};

/**
 * Derive JSON-safe signal examples from authored payloads. Payloads that JSON
 * cannot represent are left out, and the result is `undefined` when none
 * remain.
 */
export const deriveStructuredSignalExamples = (
  examples: readonly unknown[] | undefined
): readonly StructuredSignalExample[] | undefined => {
  if (examples === undefined || examples.length === 0) {
    return undefined;
  }

  const derived = examples
    .map(deriveSignalExample)
    .filter(
      (example): example is StructuredSignalExample => example !== undefined
    );

  return derived.length > 0 ? Object.freeze(derived) : undefined;
};
