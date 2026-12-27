/**
 * Recursive, variance-aware comparison of the JSON Schemas a topo graph saves.
 *
 * A caller sends a trail's input and receives its output, so the two directions
 * break in opposite ways: an input that accepts less, or an output that may
 * carry more, breaks a caller written against the saved graph. The walk records
 * each difference as narrowing, widening or neither, and the subject's variance
 * turns that into a severity. A difference the walk cannot classify is breaking.
 *
 * A saved schema is `{}` for every type it cannot describe, such as a date, a
 * record or a tuple. Such a node states nothing about its values, so the walk
 * never reads a change to or from one as narrowing or widening: it is a type
 * change, which every variance treats as breaking.
 */

import type { DiffEntry, JsonSchema } from './types.js';

type Severity = DiffEntry['severity'];

/** How a schema position reacts to accepting fewer or more values. */
export type SchemaVariance = 'input' | 'invariant' | 'output';

/** The schema being compared, named the way its details should read. */
export interface SchemaDiffSubject {
  /**
   * Lower-case noun phrase: `input`, `output`, `entity`, `payload` or
   * `layer "tenant" input`.
   */
  readonly label: string;
  readonly variance: SchemaVariance;
}

/** One difference between two schemas, with its wording and severity. */
export interface SchemaDiffDetail {
  readonly message: string;
  readonly severity: Severity;
}

type Effect = 'behavior' | 'break' | 'narrow' | 'note' | 'widen';

/**
 * Every phrase a detail can end with, and what it means for the set of values
 * the schema accepts. Rendering and {@link deriveSchemaDiffDetailSeverity} both
 * read this table, so a detail's wording and its severity cannot drift apart.
 */
const PHRASE_EFFECTS = {
  'added under a built-in object member name': 'break',
  'annotation updated': 'note',
  changed: 'break',
  'changed from optional to required': 'narrow',
  'changed from required to optional': 'widen',
  'constraint changed': 'break',
  'constraint loosened': 'widen',
  'constraint tightened': 'narrow',
  declared: 'narrow',
  'default added': 'note',
  'default changed': 'behavior',
  'enum constraint added': 'narrow',
  'enum constraint removed': 'widen',
  'enum values added': 'widen',
  'enum values removed': 'narrow',
  'keyword changed': 'break',
  removed: 'break',
  'type changed': 'break',
  'type narrowed': 'narrow',
  'type widened': 'widen',
  'union member added': 'widen',
  'union member removed': 'narrow',
  'union members restated': 'note',
} as const satisfies Record<string, Effect>;

type Phrase = keyof typeof PHRASE_EFFECTS;

const EFFECT_SEVERITY: Record<SchemaVariance, Record<Effect, Severity>> = {
  input: {
    behavior: 'warning',
    break: 'breaking',
    narrow: 'breaking',
    note: 'info',
    widen: 'info',
  },
  invariant: {
    behavior: 'warning',
    break: 'breaking',
    narrow: 'breaking',
    note: 'info',
    widen: 'breaking',
  },
  output: {
    behavior: 'warning',
    break: 'breaking',
    narrow: 'info',
    note: 'info',
    widen: 'breaking',
  },
};

interface Finding {
  /** Set for a field that exists only in the current schema. */
  readonly added?: 'optional' | 'required' | undefined;
  readonly effect: Effect;
  readonly path: string;
  readonly phrase: string;
}

interface Walk {
  readonly findings: Finding[];
  /** Fingerprints of the nodes this comparison has already read. */
  readonly fingerprints: WeakMap<object, string>;
  readonly variance: SchemaVariance;
  /** Containment answers by fingerprint, so nested unions are read once. */
  readonly within: Map<string, boolean>;
}

const newWalk = (variance: SchemaVariance, parent?: Walk): Walk => ({
  findings: [],
  fingerprints: parent?.fingerprints ?? new WeakMap<object, string>(),
  variance,
  within: parent?.within ?? new Map<string, boolean>(),
});

interface Position {
  readonly path: string;
  /** True when the field was always there before: see {@link isAlwaysThere}. */
  readonly prevRequired: boolean;
}

type SchemaNode = Readonly<Record<string, unknown>>;

// ---------------------------------------------------------------------------
// Reading schema nodes
// ---------------------------------------------------------------------------

const isRecord = (value: unknown): value is SchemaNode =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Read an own key, so a field named `constructor` is never found by accident. */
const own = (node: SchemaNode, key: string): unknown =>
  Object.hasOwn(node, key) ? node[key] : undefined;

/** Read an own key, treating a spelled-out default as left out. */
const ownStated = (node: SchemaNode, key: string): unknown => {
  const value = own(node, key);
  // oxlint-disable-next-line no-use-before-define -- reads the keyword defaults declared with the canonical form
  return isDefaultKeyword(key, value) ? undefined : value;
};

/** Print a value, including the BigInt a literal may hold. */
const json = (value: unknown): string =>
  JSON.stringify(value, (_key, entry: unknown) =>
    typeof entry === 'bigint' ? `${entry}n` : entry
  ) ?? 'undefined';

const byJson = (left: unknown, right: unknown): number =>
  json(left).localeCompare(json(right));

const sortedKeys = (...nodes: readonly SchemaNode[]): readonly string[] =>
  [...new Set(nodes.flatMap((node) => Object.keys(node)))].toSorted();

const plain = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map(plain);
  }
  if (!isRecord(value)) {
    return value;
  }
  return Object.fromEntries(
    Object.keys(value)
      .toSorted()
      .map((key) => [key, plain(value[key])])
  );
};

const SET_KEYWORDS = new Set(['enum', 'required', 'type']);
const SCHEMA_KEYWORDS = new Set(['additionalProperties', 'items']);

const isEmptyRecord = (value: unknown): boolean =>
  isRecord(value) && Object.keys(value).length === 0;

const isOpenSchema = (value: unknown): boolean =>
  value === true || isEmptyRecord(value);

const isZero = (value: unknown): boolean => value === 0;

/** Spellings that say exactly what leaving the keyword out says. */
const DEFAULT_KEYWORDS: Record<string, (value: unknown) => boolean> = {
  additionalProperties: isOpenSchema,
  items: isOpenSchema,
  minItems: isZero,
  minLength: isZero,
  minProperties: isZero,
  properties: isEmptyRecord,
  required: (value) => Array.isArray(value) && value.length === 0,
  uniqueItems: (value) => value === false,
};

const isDefaultKeyword = (key: string, value: unknown): boolean =>
  Object.hasOwn(DEFAULT_KEYWORDS, key) &&
  DEFAULT_KEYWORDS[key]?.(value) === true;

/**
 * Canonical form of a schema: keys sorted, and order dropped only where JSON
 * Schema gives it no meaning. A `default` or an unknown keyword keeps its
 * array order. An enum of both booleans is written as the boolean type.
 */
const canonicalSchema = (stated: unknown): unknown => {
  if (!isRecord(stated)) {
    return plain(stated);
  }
  // oxlint-disable-next-line no-use-before-define -- reads the value lists declared with the unions
  const node = joinBooleans(stated);
  return Object.fromEntries(
    Object.keys(node)
      .filter((key) => !isDefaultKeyword(key, node[key]))
      .toSorted()
      // oxlint-disable-next-line no-use-before-define -- mutually recursive with canonicalKeyword
      .map((key) => [key, canonicalKeyword(key, node[key])])
  );
};

const canonicalKeyword = (key: string, value: unknown): unknown => {
  if (key === 'properties' && isRecord(value)) {
    return Object.fromEntries(
      Object.keys(value)
        .toSorted()
        .map((name) => [name, canonicalSchema(value[name])])
    );
  }
  if (key === 'anyOf' && Array.isArray(value)) {
    return value.map(canonicalSchema).toSorted(byJson);
  }
  if (SET_KEYWORDS.has(key) && Array.isArray(value)) {
    return value.map(plain).toSorted(byJson);
  }
  return SCHEMA_KEYWORDS.has(key) ? canonicalSchema(value) : plain(value);
};

const fingerprint = (walk: Walk, node: unknown): string => {
  if (typeof node !== 'object' || node === null) {
    return json(canonicalSchema(node));
  }
  const known = walk.fingerprints.get(node);
  if (known !== undefined) {
    return known;
  }
  const computed = json(canonicalSchema(node));
  walk.fingerprints.set(node, computed);
  return computed;
};

const keywordFingerprint = (node: SchemaNode, key: string): string =>
  Object.hasOwn(node, key) && !isDefaultKeyword(key, node[key])
    ? json(canonicalKeyword(key, node[key]))
    : '';

const ANNOTATION_KEYWORDS = [
  '$comment',
  '$schema',
  'deprecated',
  'description',
  'examples',
  'title',
] as const;

const NON_STRUCTURAL = new Set<string>([...ANNOTATION_KEYWORDS, 'default']);

/** The part of a node that decides which values it accepts. */
const structural = (node: SchemaNode): SchemaNode =>
  Object.fromEntries(
    Object.keys(node)
      .filter((key) => !NON_STRUCTURAL.has(key))
      .map((key) => [key, node[key]])
  );

/**
 * True for a node that states nothing about the values it accepts. The saved
 * schema of a type the converter cannot describe looks exactly like this.
 */
const isUndescribed = (node: SchemaNode): boolean =>
  Object.keys(node).every((key) => NON_STRUCTURAL.has(key));

const NEVER = Symbol('never');
const OPAQUE = Symbol('opaque');

/** Fold the boolean schemas into the walk: `true` is `{}`, `false` is never. */
const normalize = (
  node: unknown
): SchemaNode | typeof NEVER | typeof OPAQUE => {
  if (node === true) {
    return {};
  }
  if (node === false) {
    return NEVER;
  }
  return isRecord(node) ? node : OPAQUE;
};

const typeOfValue = (value: unknown): string => {
  if (value === null) {
    return 'null';
  }
  if (Array.isArray(value)) {
    return 'array';
  }
  if (typeof value === 'number') {
    return Number.isInteger(value) ? 'integer' : 'number';
  }
  return typeof value;
};

type TypeSet = ReadonlySet<string> | undefined;

const isStringArray = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');

/** Declared types; `undefined` means the node accepts every type. */
const declaredTypes = (node: SchemaNode): TypeSet | typeof OPAQUE => {
  const type = own(node, 'type');
  if (type === undefined) {
    return undefined;
  }
  if (typeof type === 'string') {
    return new Set([type]);
  }
  return isStringArray(type) ? new Set(type) : OPAQUE;
};

const covers = (types: TypeSet, type: string): boolean =>
  types === undefined ||
  types.has(type) ||
  (type === 'integer' && types.has('number'));

const listedValues = (node: SchemaNode): readonly unknown[] | undefined => {
  if (Object.hasOwn(node, 'const')) {
    return [node['const']];
  }
  const values = own(node, 'enum');
  return Array.isArray(values) ? values : undefined;
};

/**
 * The values a node lists with `const` or `enum`, less any its own `type`
 * rules out. `undefined` when the node lists none.
 */
const valueSet = (node: SchemaNode): readonly unknown[] | undefined => {
  const values = listedValues(node);
  const declared = declaredTypes(node);
  return values === undefined || declared === undefined || declared === OPAQUE
    ? values
    : values.filter((value) => covers(declared, typeOfValue(value)));
};

const BOOLEANS = [false, true] as const;

/** True when the values are `true` and `false` and nothing else. */
const listsBothBooleans = (values: readonly unknown[]): boolean =>
  values.every((value) => typeof value === 'boolean') &&
  BOOLEANS.every((value) => values.includes(value));

const effectiveTypes = (node: SchemaNode): TypeSet => {
  const declared = declaredTypes(node);
  if (declared !== undefined && declared !== OPAQUE) {
    return declared;
  }
  const values = valueSet(node);
  return values === undefined ? undefined : new Set(values.map(typeOfValue));
};

const MAX_DESCRIPTION = 80;

const clip = (text: string): string =>
  text.length > MAX_DESCRIPTION
    ? `${text.slice(0, MAX_DESCRIPTION - 1)}…`
    : text;

const describeTyped = (node: SchemaNode): string => {
  const type = own(node, 'type');
  if (type === 'array') {
    // oxlint-disable-next-line no-use-before-define -- mutually recursive with describe
    return `array<${describe(own(node, 'items') ?? {})}>`;
  }
  if (typeof type === 'string') {
    return type;
  }
  return isStringArray(type) && type.length > 0 ? type.join(' | ') : 'unknown';
};

const describe = (node: unknown): string => {
  const normalized = normalize(node);
  if (normalized === NEVER) {
    return 'never';
  }
  if (normalized === OPAQUE) {
    return 'unknown';
  }
  const values = valueSet(normalized);
  if (values !== undefined) {
    if (listsBothBooleans(values)) {
      return 'boolean';
    }
    return values.length === 0 ? 'never' : values.map(json).join(' | ');
  }
  const members = own(normalized, 'anyOf');
  return Array.isArray(members)
    ? members.map(describe).join(' | ')
    : describeTyped(normalized);
};

const joinPath = (path: string, key: string): string =>
  path === '' ? key : `${path}.${key}`;

// ---------------------------------------------------------------------------
// Recording findings
// ---------------------------------------------------------------------------

const emit = (
  walk: Walk,
  at: Position,
  phrase: Phrase,
  argument?: string
): void => {
  walk.findings.push({
    effect: PHRASE_EFFECTS[phrase],
    path: at.path,
    phrase: argument === undefined ? phrase : `${phrase}: ${clip(argument)}`,
  });
};

const emitAdded = (walk: Walk, path: string, required: boolean): void => {
  walk.findings.push({
    added: required ? 'required' : 'optional',
    effect: required ? 'narrow' : 'note',
    path,
    phrase: 'added',
  });
};

// ---------------------------------------------------------------------------
// Annotations, defaults and constraints
// ---------------------------------------------------------------------------

interface NodePair {
  readonly at: Position;
  readonly consumed: Set<string>;
  readonly curr: SchemaNode;
  readonly prev: SchemaNode;
  readonly walk: Walk;
}

const differs = (pair: NodePair, key: string): boolean =>
  keywordFingerprint(pair.prev, key) !== keywordFingerprint(pair.curr, key);

const compareAnnotations = (pair: NodePair): void => {
  for (const key of ANNOTATION_KEYWORDS) {
    pair.consumed.add(key);
    if (differs(pair, key)) {
      emit(pair.walk, pair.at, 'annotation updated', key);
    }
  }
};

const describeDefault = (node: SchemaNode): string =>
  Object.hasOwn(node, 'default') ? json(node['default']) : '(none)';

/**
 * A default never changes which values are accepted, only what a caller who
 * omits the field gets. Nobody could omit a field that was required, so a
 * default arriving there changes nothing for an existing caller.
 */
const compareDefaults = (pair: NodePair): void => {
  pair.consumed.add('default');
  if (!differs(pair, 'default')) {
    return;
  }
  if (pair.at.prevRequired && !Object.hasOwn(pair.prev, 'default')) {
    emit(pair.walk, pair.at, 'default added', describeDefault(pair.curr));
    return;
  }
  emit(
    pair.walk,
    pair.at,
    'default changed',
    `${describeDefault(pair.prev)} -> ${describeDefault(pair.curr)}`
  );
};

const BOUNDS: readonly (readonly [string, 'lower' | 'upper'])[] = [
  ['exclusiveMaximum', 'upper'],
  ['exclusiveMinimum', 'lower'],
  ['maxItems', 'upper'],
  ['maxLength', 'upper'],
  ['maxProperties', 'upper'],
  ['maximum', 'upper'],
  ['minItems', 'lower'],
  ['minLength', 'lower'],
  ['minProperties', 'lower'],
  ['minimum', 'lower'],
];

const isBound = (value: unknown): value is number | undefined =>
  value === undefined || typeof value === 'number';

const compareBound = (
  pair: NodePair,
  key: string,
  side: 'lower' | 'upper'
): void => {
  pair.consumed.add(key);
  const prev = ownStated(pair.prev, key);
  const curr = ownStated(pair.curr, key);
  if (prev === curr) {
    return;
  }
  if (!isBound(prev) || !isBound(curr)) {
    emit(pair.walk, pair.at, 'constraint changed', key);
    return;
  }
  const open = side === 'lower' ? -Infinity : Infinity;
  const tighter =
    side === 'lower'
      ? (curr ?? open) > (prev ?? open)
      : (curr ?? open) < (prev ?? open);
  emit(
    pair.walk,
    pair.at,
    tighter ? 'constraint tightened' : 'constraint loosened',
    `${key} ${prev ?? 'none'} -> ${curr ?? 'none'}`
  );
};

/** Keywords that only ever exclude values, so their presence narrows. */
const PRESENCE_CONSTRAINTS = ['format', 'multipleOf', 'pattern', 'uniqueItems'];

const isAbsentConstraint = (node: SchemaNode, key: string): boolean =>
  !Object.hasOwn(node, key) || node[key] === false;

const comparePresence = (pair: NodePair, key: string): void => {
  pair.consumed.add(key);
  const wasAbsent = isAbsentConstraint(pair.prev, key);
  const isAbsent = isAbsentConstraint(pair.curr, key);
  if (wasAbsent && isAbsent) {
    return;
  }
  if (wasAbsent) {
    emit(pair.walk, pair.at, 'constraint tightened', `${key} added`);
  } else if (isAbsent) {
    emit(pair.walk, pair.at, 'constraint loosened', `${key} removed`);
  } else if (differs(pair, key)) {
    emit(pair.walk, pair.at, 'constraint changed', key);
  }
};

const compareConstraints = (pair: NodePair): void => {
  for (const [key, side] of BOUNDS) {
    compareBound(pair, key, side);
  }
  for (const key of PRESENCE_CONSTRAINTS) {
    comparePresence(pair, key);
  }
};

// ---------------------------------------------------------------------------
// Types and value sets
// ---------------------------------------------------------------------------

const compareTypes = (pair: NodePair): void => {
  const prev = declaredTypes(pair.prev);
  const curr = declaredTypes(pair.curr);
  if (prev === OPAQUE || curr === OPAQUE) {
    return;
  }
  pair.consumed.add('type');
  if (prev === undefined && curr === undefined) {
    return;
  }
  const change = `${describeTyped(pair.prev)} -> ${describeTyped(pair.curr)}`;
  // A node that names no type is not known to accept every type.
  if (prev === undefined || curr === undefined) {
    emit(pair.walk, pair.at, 'type changed', change);
    return;
  }
  const lost = [...prev].some((type) => !covers(curr, type));
  const gained = [...curr].some((type) => !covers(prev, type));
  if (!lost && !gained) {
    return;
  }
  if (lost && gained) {
    emit(pair.walk, pair.at, 'type changed', change);
  } else {
    emit(pair.walk, pair.at, lost ? 'type narrowed' : 'type widened', change);
  }
};

const listValues = (values: readonly unknown[]): string =>
  values.map(json).toSorted().join(', ');

const compareBothValueSets = (
  pair: NodePair,
  prev: readonly unknown[],
  curr: readonly unknown[]
): void => {
  const before = new Set(prev.map(json));
  const after = new Set(curr.map(json));
  const removed = prev.filter((value) => !after.has(json(value)));
  const added = curr.filter((value) => !before.has(json(value)));
  if (removed.length > 0) {
    emit(pair.walk, pair.at, 'enum values removed', listValues(removed));
  }
  if (added.length > 0) {
    emit(pair.walk, pair.at, 'enum values added', listValues(added));
  }
};

/** One side lists its values and the other only names a type. */
const compareOneValueSet = (
  pair: NodePair,
  values: readonly unknown[],
  listed: 'curr' | 'prev'
): void => {
  const open = declaredTypes(listed === 'prev' ? pair.curr : pair.prev);
  if (
    open === undefined ||
    open === OPAQUE ||
    !values.every((value) => covers(open, typeOfValue(value)))
  ) {
    emit(
      pair.walk,
      pair.at,
      'type changed',
      `${describe(pair.prev)} -> ${describe(pair.curr)}`
    );
    return;
  }
  emit(
    pair.walk,
    pair.at,
    listed === 'prev' ? 'enum constraint removed' : 'enum constraint added',
    listValues(values)
  );
};

const compareValues = (pair: NodePair): void => {
  const prev = valueSet(pair.prev);
  const curr = valueSet(pair.curr);
  if (prev === undefined && curr === undefined) {
    compareTypes(pair);
    return;
  }
  for (const key of ['const', 'enum', 'type']) {
    pair.consumed.add(key);
  }
  if (prev !== undefined && curr !== undefined) {
    compareBothValueSets(pair, prev, curr);
  } else if (prev === undefined) {
    compareOneValueSet(pair, curr ?? [], 'curr');
  } else {
    compareOneValueSet(pair, prev, 'prev');
  }
};

// ---------------------------------------------------------------------------
// Objects and arrays
// ---------------------------------------------------------------------------

interface ObjectShape {
  readonly properties: SchemaNode;
  readonly required: ReadonlySet<string>;
}

const objectShape = (node: SchemaNode): ObjectShape | undefined => {
  const properties = own(node, 'properties') ?? {};
  const required = own(node, 'required') ?? [];
  return isRecord(properties) && isStringArray(required)
    ? { properties, required: new Set(required) }
    : undefined;
};

const hasField = (shape: ObjectShape, key: string): boolean =>
  Object.hasOwn(shape.properties, key) || shape.required.has(key);

/** The schema a key must satisfy: its own, or the one for undeclared keys. */
const fieldSchema = (
  node: SchemaNode,
  shape: ObjectShape,
  key: string
): unknown =>
  own(shape.properties, key) ?? own(node, 'additionalProperties') ?? {};

/**
 * Whether a field cannot be missing. Validating an output fills in a saved
 * default, so its reader always gets the field; the sender of an input with a
 * default may still leave it out.
 */
const isAlwaysThere = (
  walk: Walk,
  shape: ObjectShape,
  key: string,
  schema: unknown
): boolean =>
  shape.required.has(key) ||
  (walk.variance === 'output' &&
    Object.hasOwn(shape.properties, key) &&
    isRecord(schema) &&
    Object.hasOwn(schema, 'default'));

/** Compare a field with the schema that governed its key before. */
const compareFieldSchemas = (
  pair: NodePair,
  key: string,
  prevSchema: unknown,
  prev: ObjectShape,
  curr: ObjectShape
): void => {
  const currSchema = fieldSchema(pair.curr, curr, key);
  const at: Position = {
    path: joinPath(pair.at.path, key),
    prevRequired: isAlwaysThere(pair.walk, prev, key, prevSchema),
  };
  const currRequired = isAlwaysThere(pair.walk, curr, key, currSchema);
  // oxlint-disable-next-line no-use-before-define -- mutually recursive with compareNodes
  compareNodes(pair.walk, prevSchema, currSchema, at);
  if (!at.prevRequired && currRequired) {
    emit(pair.walk, at, 'changed from optional to required');
  } else if (at.prevRequired && !currRequired) {
    emit(pair.walk, at, 'changed from required to optional');
  }
};

/**
 * The schema an undeclared key had to satisfy, when the object constrained
 * its additional properties. `undefined` when any value was allowed.
 */
const constrainedAdditional = (node: SchemaNode): unknown => {
  const additional = own(node, 'additionalProperties');
  const open =
    additional === undefined ||
    additional === true ||
    (isRecord(additional) && Object.keys(structural(additional)).length === 0);
  return open ? undefined : additional;
};

/**
 * True for a name every object already has a member under, such as
 * `constructor` or `toString`. A validator that reads members by name finds
 * the inherited one, so an object without the field stops validating once the
 * field is declared, optional or not.
 */
const isInheritedName = (key: string): boolean => key in Object.prototype;

const compareAddedField = (
  pair: NodePair,
  key: string,
  prev: ObjectShape,
  curr: ObjectShape
): void => {
  if (isInheritedName(key)) {
    emit(
      pair.walk,
      { path: joinPath(pair.at.path, key), prevRequired: false },
      'added under a built-in object member name'
    );
    return;
  }
  const governing = constrainedAdditional(pair.prev);
  if (governing === undefined) {
    emitAdded(pair.walk, joinPath(pair.at.path, key), curr.required.has(key));
  } else {
    // The key was already governed, so declaring it changes what it accepts.
    compareFieldSchemas(pair, key, governing, prev, curr);
  }
};

const compareField = (
  pair: NodePair,
  key: string,
  prev: ObjectShape,
  curr: ObjectShape
): void => {
  const inPrev = hasField(prev, key);
  if (inPrev && hasField(curr, key)) {
    compareFieldSchemas(
      pair,
      key,
      fieldSchema(pair.prev, prev, key),
      prev,
      curr
    );
  } else if (inPrev) {
    emit(
      pair.walk,
      { path: joinPath(pair.at.path, key), prevRequired: false },
      'removed'
    );
  } else {
    compareAddedField(pair, key, prev, curr);
  }
};

const compareObject = (pair: NodePair): void => {
  const prev = objectShape(pair.prev);
  const curr = objectShape(pair.curr);
  if (prev === undefined || curr === undefined) {
    return;
  }
  for (const key of ['additionalProperties', 'properties', 'required']) {
    pair.consumed.add(key);
  }
  const keys = new Set([
    ...Object.keys(prev.properties),
    ...Object.keys(curr.properties),
    ...prev.required,
    ...curr.required,
  ]);
  for (const key of [...keys].toSorted()) {
    compareField(pair, key, prev, curr);
  }
  // oxlint-disable-next-line no-use-before-define -- mutually recursive with compareNodes
  compareNodes(
    pair.walk,
    own(pair.prev, 'additionalProperties') ?? true,
    own(pair.curr, 'additionalProperties') ?? true,
    { path: joinPath(pair.at.path, '*'), prevRequired: false }
  );
};

const compareArray = (pair: NodePair): void => {
  pair.consumed.add('items');
  // oxlint-disable-next-line no-use-before-define -- mutually recursive with compareNodes
  compareNodes(
    pair.walk,
    own(pair.prev, 'items') ?? true,
    own(pair.curr, 'items') ?? true,
    { path: `${pair.at.path}[]`, prevRequired: false }
  );
};

const CONTAINER_KEYWORDS: Record<'array' | 'object', readonly string[]> = {
  array: ['items'],
  object: ['additionalProperties', 'properties', 'required'],
};

const CONTAINER_COMPARE: Record<'array' | 'object', (pair: NodePair) => void> =
  {
    array: compareArray,
    object: compareObject,
  };

/**
 * Compare container keywords only where both sides can hold that container.
 * When one side cannot, the type change is already recorded and the keywords
 * add nothing; when neither can, the final sweep reports them.
 */
const compareContainer = (pair: NodePair, type: 'array' | 'object'): void => {
  const before = covers(effectiveTypes(pair.prev), type);
  const after = covers(effectiveTypes(pair.curr), type);
  if (before && after) {
    CONTAINER_COMPARE[type](pair);
  } else if (before || after) {
    for (const key of CONTAINER_KEYWORDS[type]) {
      pair.consumed.add(key);
    }
  }
};

const compareShape = (pair: NodePair): void => {
  compareValues(pair);
  compareConstraints(pair);
  compareContainer(pair, 'object');
  compareContainer(pair, 'array');
};

// ---------------------------------------------------------------------------
// Unions
// ---------------------------------------------------------------------------

/**
 * Members of a pure `anyOf`, flattened. `undefined` when the node is not a
 * union, and `OPAQUE` when `anyOf` sits beside other structural keywords.
 */
const unionMembers = (
  node: SchemaNode
): readonly unknown[] | typeof OPAQUE | undefined => {
  if (!Object.hasOwn(node, 'anyOf')) {
    return undefined;
  }
  const members = node['anyOf'];
  if (!Array.isArray(members) || Object.keys(structural(node)).length !== 1) {
    return OPAQUE;
  }
  return members.flatMap((member: unknown): readonly unknown[] => {
    const nested = isRecord(member) ? unionMembers(member) : undefined;
    return Array.isArray(nested) ? nested : [member];
  });
};

/** Unions nested inside a union, which {@link unionMembers} flattens away. */
const nestedUnions = (node: SchemaNode): readonly SchemaNode[] => {
  const members = own(node, 'anyOf');
  return Array.isArray(members)
    ? members.flatMap((member: unknown): readonly SchemaNode[] =>
        isRecord(member) && Array.isArray(unionMembers(member))
          ? [member, ...nestedUnions(member)]
          : []
      )
    : [];
};

const memberKind = (member: unknown): string | undefined => {
  if (!isRecord(member)) {
    return undefined;
  }
  if (valueSet(member) !== undefined) {
    return 'values';
  }
  const type = own(member, 'type');
  return typeof type === 'string' ? type : undefined;
};

const discriminator = (member: SchemaNode, key: string): string | undefined => {
  const property = own(objectShape(member)?.properties ?? {}, key);
  const values = isRecord(property) ? valueSet(property) : undefined;
  return values?.length === 1 ? json(values[0]) : undefined;
};

/**
 * Count the discriminators two object members share. `undefined` when one of
 * them differs, which makes the members variants no value can satisfy at once.
 */
const sharedDiscriminators = (
  prev: SchemaNode,
  curr: SchemaNode
): number | undefined => {
  let shared = 0;
  for (const key of Object.keys(objectShape(prev)?.properties ?? {})) {
    const before = discriminator(prev, key);
    const after = before === undefined ? undefined : discriminator(curr, key);
    if (before !== undefined && after !== undefined) {
      if (before !== after) {
        return undefined;
      }
      shared += 1;
    }
  }
  return shared;
};

/**
 * How well two changed members line up: 0 for different kinds or variants of
 * a discriminated union, higher for each discriminator they share.
 */
const affinity = (prev: unknown, curr: unknown): number => {
  const kind = memberKind(prev);
  if (kind === undefined || kind !== memberKind(curr)) {
    return 0;
  }
  if (kind !== 'object' || !isRecord(prev) || !isRecord(curr)) {
    return 1;
  }
  const shared = sharedDiscriminators(prev, curr);
  return shared === undefined ? 0 : shared + 1;
};

/** True for two object members told apart by a discriminator. */
const areDistinctVariants = (prev: unknown, curr: unknown): boolean =>
  isRecord(prev) &&
  isRecord(curr) &&
  memberKind(prev) === 'object' &&
  memberKind(curr) === 'object' &&
  sharedDiscriminators(prev, curr) === undefined;

const dropEqualMembers = (
  walk: Walk,
  prev: readonly unknown[],
  curr: readonly unknown[]
): {
  readonly curr: unknown[];
  readonly kept: unknown[];
  readonly prev: unknown[];
} => {
  const remaining = [...curr];
  const remainingPrints = remaining.map((member) => fingerprint(walk, member));
  const changed: unknown[] = [];
  const kept: unknown[] = [];
  for (const member of prev) {
    const index = remainingPrints.indexOf(fingerprint(walk, member));
    if (index === -1) {
      changed.push(member);
    } else {
      kept.push(member);
      remaining.splice(index, 1);
      remainingPrints.splice(index, 1);
    }
  }
  return { curr: remaining, kept, prev: changed };
};

const bestMatch = (
  member: unknown,
  candidates: readonly unknown[],
  isEligible: (candidate: unknown) => boolean
): number => {
  let best = -1;
  let bestScore = 0;
  for (const [index, candidate] of candidates.entries()) {
    const score = affinity(member, candidate);
    if (score > bestScore && isEligible(candidate)) {
      best = index;
      bestScore = score;
    }
  }
  return best;
};

/** Whether a node, or one inside it, states nothing about its values. */
const holdsUndescribed = (node: unknown): boolean => {
  if (!isRecord(node)) {
    return node === true;
  }
  const properties = own(node, 'properties');
  const members = own(node, 'anyOf');
  const children = [
    ...(isRecord(properties) ? Object.values(properties) : []),
    ...(Array.isArray(members) ? members : []),
    ...(Object.hasOwn(node, 'items') ? [node['items']] : []),
  ];
  return isUndescribed(node) || children.some(holdsUndescribed);
};

/**
 * True when every value `inner` accepts is also accepted by `outer`.
 *
 * Stricter than a field-by-field diff: a field only `outer` declares limits
 * what `outer` accepts under that key, so it counts against containment even
 * though adding an optional field to an object is reported as informational.
 * Two undescribed nodes look alike but may accept different values, so nothing
 * is known to contain one.
 */
const isWithin = (parent: Walk, inner: unknown, outer: unknown): boolean => {
  if (holdsUndescribed(inner) || areDistinctVariants(inner, outer)) {
    return false;
  }
  const key = `${fingerprint(parent, inner)}\n${fingerprint(parent, outer)}`;
  const known = parent.within.get(key);
  if (known !== undefined) {
    return known;
  }
  const walk = newWalk(parent.variance, parent);
  // oxlint-disable-next-line no-use-before-define -- mutually recursive with compareNodes
  compareNodes(walk, inner, outer, { path: '', prevRequired: false });
  const contained = !walk.findings.some(
    (finding) =>
      finding.added !== undefined ||
      finding.effect === 'narrow' ||
      finding.effect === 'break'
  );
  parent.within.set(key, contained);
  return contained;
};

/**
 * Set aside the changed members of a union that another of its members accepts
 * all of. They say nothing about what the union accepts.
 */
const dropRedundantMembers = (
  walk: Walk,
  kept: readonly unknown[],
  changed: readonly unknown[]
): { readonly members: unknown[]; readonly redundant: unknown[] } => {
  const members = [...changed];
  const redundant: unknown[] = [];
  for (const member of changed) {
    const others = members.filter((other) => other !== member);
    if ([...kept, ...others].some((other) => isWithin(walk, member, other))) {
      members.splice(members.indexOf(member), 1);
      redundant.push(member);
    }
  }
  return { members, redundant };
};

const VALUE_KEYWORDS = new Set(['const', 'enum', 'type']);

/** The values of a member that says nothing else about what it accepts. */
const plainValues = (member: unknown): readonly unknown[] | undefined =>
  isRecord(member) &&
  Object.keys(structural(member)).every((key) => VALUE_KEYWORDS.has(key))
    ? valueSet(member)
    : undefined;

/** Write a boolean member as its two values, so `true | false` equals it. */
const listBooleans = (member: unknown): unknown => {
  if (
    !isRecord(member) ||
    json(structural(member)) !== json({ type: 'boolean' })
  ) {
    return member;
  }
  const { type: _type, ...rest } = member;
  return { ...rest, enum: BOOLEANS };
};

/** The reverse of {@link listBooleans}. */
const joinBooleans = (node: SchemaNode): SchemaNode => {
  const values = plainValues(node);
  if (values === undefined || !listsBothBooleans(values)) {
    return node;
  }
  const { const: _const, enum: _enum, ...rest } = node;
  return { ...rest, type: 'boolean' };
};

const isAccepted = (
  walk: Walk,
  value: unknown,
  members: readonly unknown[]
): boolean =>
  members.some((member) => {
    const values = plainValues(member);
    return values === undefined
      ? isWithin(walk, { const: value }, member)
      : values.some((candidate) => json(candidate) === json(value));
  });

/**
 * Join the members that only list values, so `'a' | 'b'` compares the same
 * whether it was saved as one enum or as a member for each literal.
 */
const joinValueMembers = (
  members: readonly unknown[]
): { readonly joined: readonly SchemaNode[]; readonly members: unknown[] } => {
  const listed = members.filter(
    (member): member is SchemaNode => plainValues(member) !== undefined
  );
  if (listed.length < 2) {
    return { joined: [], members: [...members] };
  }
  const values = new Map(
    listed
      .flatMap((member) => plainValues(member) ?? [])
      .map((value) => [json(value), value])
  );
  return {
    joined: listed,
    members: [
      { enum: [...values.values()] },
      ...members.filter((member) => plainValues(member) === undefined),
    ],
  };
};

/**
 * Add the values of `other` that another member of the same union accepts, so
 * comparing one pair of members does not report a value the union never lost.
 */
const withAcceptedValues = (
  walk: Walk,
  member: unknown,
  other: unknown,
  union: readonly unknown[]
): unknown => {
  const values = plainValues(member);
  if (!isRecord(member) || values === undefined) {
    return member;
  }
  const listed = new Set(values.map(json));
  const accepted = (plainValues(other) ?? []).filter(
    (value) => !listed.has(json(value)) && isAccepted(walk, value, union)
  );
  if (accepted.length === 0) {
    return member;
  }
  const { const: _const, type: _type, ...rest } = member;
  return { ...rest, enum: [...values, ...accepted] };
};

const listsSameValues = (prev: unknown, curr: unknown): boolean => {
  const before = plainValues(prev);
  const after = plainValues(curr);
  return (
    before !== undefined &&
    after !== undefined &&
    json(before.toSorted(byJson)) === json(after.toSorted(byJson))
  );
};

/** The part of a member no other member accepts, or `undefined` for none. */
const uncoveredPart = (
  walk: Walk,
  member: unknown,
  union: readonly unknown[]
): unknown => {
  if (union.some((candidate) => isWithin(walk, member, candidate))) {
    return undefined;
  }
  const values = plainValues(member);
  if (values === undefined) {
    return member;
  }
  const uncovered = values.filter((value) => !isAccepted(walk, value, union));
  return uncovered.length === 0 ? undefined : { enum: uncovered };
};

/** Every value the nodes state for a keyword, in an order-free form. */
const statedValues = (nodes: readonly unknown[], key: string): string =>
  nodes
    .filter(isRecord)
    .filter((node) => Object.hasOwn(node, key))
    .map((node) => json(plain(node[key])))
    .toSorted()
    .join(', ');

/**
 * Pair the changed members of two unions. A member goes first to one that
 * accepts all it does, then to one it accepts all of, so that a change to one
 * member is not reported against another. What is left pairs by kind, except a
 * member the other union accepts anyway, which lost and gained nothing.
 */
const pairMembers = (
  walk: Walk,
  prev: readonly unknown[],
  curr: readonly unknown[],
  unions: {
    readonly curr: readonly unknown[];
    readonly prev: readonly unknown[];
  }
): {
  readonly added: readonly unknown[];
  readonly pairs: readonly (readonly [prev: unknown, curr: unknown])[];
  readonly removed: readonly unknown[];
} => {
  const added = [...curr];
  const pairs: (readonly [prev: unknown, curr: unknown])[] = [];
  const pairBy = (
    members: readonly unknown[],
    find: (member: unknown) => number
  ): readonly unknown[] =>
    members.filter((member) => {
      const index = find(member);
      if (index === -1) {
        return true;
      }
      pairs.push([member, added[index]]);
      added.splice(index, 1);
      return false;
    });
  // A single pair has no other member to be confused with.
  const isLone = prev.length <= 1 && curr.length <= 1;
  const isCovered = (member: unknown, union: readonly unknown[]): boolean =>
    !isLone && uncoveredPart(walk, member, union) === undefined;
  let removed = prev;
  if (!isLone) {
    removed = pairBy(removed, (member) =>
      added.findIndex(
        (other) => affinity(member, other) > 0 && isWithin(walk, member, other)
      )
    );
    removed = pairBy(removed, (member) =>
      added.findIndex(
        (other) => affinity(member, other) > 0 && isWithin(walk, other, member)
      )
    );
  }
  removed = pairBy(removed, (member) =>
    isCovered(member, unions.curr)
      ? -1
      : bestMatch(member, added, (other) => !isCovered(other, unions.prev))
  );
  return { added, pairs, removed };
};

/** A default and the path of the field that states it. */
type StatedDefault = readonly [path: string, value: string];

const ownDefault = (node: unknown, path: string): readonly StatedDefault[] =>
  isRecord(node) && Object.hasOwn(node, 'default')
    ? [[path, json(plain(node['default']))]]
    : [];

/** The defaults a node states for itself and for every field inside it. */
const allDefaults = (node: unknown, path: string): readonly StatedDefault[] => {
  if (!isRecord(node)) {
    return [];
  }
  const properties = own(node, 'properties');
  const members = own(node, 'anyOf');
  return [
    ...ownDefault(node, path),
    ...(isRecord(properties)
      ? Object.entries(properties).flatMap(([key, value]) =>
          allDefaults(value, joinPath(path, key))
        )
      : []),
    ...allDefaults(own(node, 'items'), `${path}[]`),
    ...allDefaults(own(node, 'additionalProperties'), joinPath(path, '*')),
    ...(Array.isArray(members)
      ? members.flatMap((member: unknown) => allDefaults(member, path))
      : []),
  ];
};

/** Report defaults on nodes that have no counterpart to be compared with. */
const compareStatedDefaults = (
  walk: Walk,
  prev: readonly StatedDefault[],
  curr: readonly StatedDefault[],
  at: Position
): void => {
  const valuesAt = (stated: readonly StatedDefault[], path: string): string =>
    stated
      .flatMap(([where, value]) => (where === path ? [value] : []))
      .toSorted()
      .join(', ');
  const paths = new Set([...prev, ...curr].map(([path]) => path));
  for (const path of [...paths].toSorted()) {
    const before = valuesAt(prev, path);
    const after = valuesAt(curr, path);
    if (before !== after) {
      emit(
        walk,
        { ...at, path },
        'default changed',
        `${before || '(none)'} -> ${after || '(none)'}`
      );
    }
  }
};

/**
 * Report defaults and annotations on nodes that disappear when a union is
 * flattened or its value members are joined.
 */
const compareFoldedNodes = (
  walk: Walk,
  prev: readonly SchemaNode[],
  curr: readonly SchemaNode[],
  at: Position
): void => {
  for (const key of ANNOTATION_KEYWORDS) {
    if (statedValues(prev, key) !== statedValues(curr, key)) {
      emit(walk, at, 'annotation updated', key);
    }
  }
  compareStatedDefaults(
    walk,
    prev.flatMap((node) => ownDefault(node, at.path)),
    curr.flatMap((node) => ownDefault(node, at.path)),
    at
  );
};

/** A node with only the keywords that decide which values it accepts. */
const acceptance = (node: unknown): unknown => {
  if (!isRecord(node)) {
    return node;
  }
  return Object.fromEntries(
    Object.entries(structural(node)).map(([key, value]) => {
      if (key === 'properties' && isRecord(value)) {
        const fields = Object.entries(value);
        return [
          key,
          Object.fromEntries(
            fields.map(([name, field]) => [name, acceptance(field)])
          ),
        ];
      }
      if (key === 'anyOf' && Array.isArray(value)) {
        return [key, value.map(acceptance)];
      }
      return [key, SCHEMA_KEYWORDS.has(key) ? acceptance(value) : value];
    })
  );
};

/**
 * Compare the members two unions set aside. Members that accept the same
 * values are the same branch, so their defaults are compared field by field;
 * the defaults of the others are compared as one list per path.
 */
const compareUnmatchedMembers = (
  walk: Walk,
  prev: {
    readonly members: readonly unknown[];
    readonly union: readonly unknown[];
  },
  curr: {
    readonly members: readonly unknown[];
    readonly union: readonly unknown[];
  },
  at: Position
): void => {
  const added = [...curr.members];
  const addedPrints = added.map((member) =>
    fingerprint(walk, acceptance(member))
  );
  const removed = prev.members.filter((member) => {
    const index = addedPrints.indexOf(fingerprint(walk, acceptance(member)));
    if (index === -1) {
      return true;
    }
    addedPrints.splice(index, 1);
    const [match] = added.splice(index, 1);
    // oxlint-disable-next-line no-use-before-define -- mutually recursive with compareNodes
    compareNodes(walk, member, match, at);
    return false;
  });
  // A member the other union does not accept is reported as a whole, so the
  // defaults of its fields are not listed beside it.
  const defaultsOf = (
    members: readonly unknown[],
    otherUnion: readonly unknown[]
  ): readonly StatedDefault[] =>
    members.flatMap((member) =>
      uncoveredPart(walk, member, otherUnion) === undefined
        ? allDefaults(member, at.path)
        : ownDefault(member, at.path)
    );
  compareStatedDefaults(
    walk,
    defaultsOf(removed, curr.union),
    defaultsOf(added, prev.union),
    at
  );
};

/** Compare two members of the same kind, one from each union. */
const compareMatchedMembers = (
  walk: Walk,
  prev: unknown,
  curr: unknown,
  at: Position
): void => {
  if (isRecord(prev) && isRecord(curr) && listsSameValues(prev, curr)) {
    // The same values written two ways differ only in what is said about them.
    compareFoldedNodes(walk, [prev], [curr], at);
  } else {
    // oxlint-disable-next-line no-use-before-define -- mutually recursive with compareNodes
    compareNodes(walk, prev, curr, at);
  }
};

/**
 * Compare two unions member by member. Equal members cancel, and a member that
 * another of its own union accepts is set aside; changed members of the same
 * kind are compared in place; a member left over is reported unless the far
 * side already accepts all of it.
 */
const compareUnion = (
  walk: Walk,
  prev: readonly unknown[],
  curr: readonly unknown[],
  at: Position
): void => {
  const changed = dropEqualMembers(walk, prev, curr);
  const reduced = {
    curr: dropRedundantMembers(walk, changed.kept, changed.curr),
    prev: dropRedundantMembers(walk, changed.kept, changed.prev),
  };
  const before = joinValueMembers(reduced.prev.members.map(listBooleans));
  const after = joinValueMembers(reduced.curr.members.map(listBooleans));
  compareFoldedNodes(walk, before.joined, after.joined, at);
  const { added, pairs, removed } = pairMembers(
    walk,
    before.members,
    after.members,
    { curr, prev }
  );
  for (const [member, match] of pairs) {
    compareMatchedMembers(
      walk,
      withAcceptedValues(walk, member, match, prev),
      withAcceptedValues(walk, match, member, curr),
      at
    );
  }
  compareUnmatchedMembers(
    walk,
    { members: [...reduced.prev.redundant, ...removed], union: prev },
    { members: [...reduced.curr.redundant, ...added], union: curr },
    at
  );
  for (const member of removed) {
    const lost = uncoveredPart(walk, member, curr);
    if (lost !== undefined) {
      emit(walk, at, 'union member removed', describe(lost));
    }
  }
  for (const member of added) {
    const gained = uncoveredPart(walk, member, prev);
    if (gained !== undefined) {
      emit(walk, at, 'union member added', describe(gained));
    }
  }
};

const compareStructure = (pair: NodePair): void => {
  const prev = unionMembers(pair.prev);
  const curr = unionMembers(pair.curr);
  if (prev === undefined && curr === undefined) {
    compareShape(pair);
    return;
  }
  if (prev === OPAQUE || curr === OPAQUE) {
    return;
  }
  for (const key of sortedKeys(pair.prev, pair.curr)) {
    pair.consumed.add(key);
  }
  const before = pair.walk.findings.length;
  compareFoldedNodes(
    pair.walk,
    nestedUnions(pair.prev),
    nestedUnions(pair.curr),
    pair.at
  );
  compareUnion(
    pair.walk,
    prev ?? [structural(pair.prev)],
    curr ?? [structural(pair.curr)],
    pair.at
  );
  // The members differ, yet both sides accept the same values.
  if (pair.walk.findings.length === before && differs(pair, 'anyOf')) {
    emit(pair.walk, pair.at, 'union members restated');
  }
};

// ---------------------------------------------------------------------------
// Walk
// ---------------------------------------------------------------------------

/**
 * Record a change between a node that states nothing about its values and one
 * that does. Returns false when both sides are of the same sort.
 */
const compareUndescribed = (pair: NodePair): boolean => {
  if (isUndescribed(pair.prev) === isUndescribed(pair.curr)) {
    return false;
  }
  for (const key of sortedKeys(pair.prev, pair.curr)) {
    pair.consumed.add(key);
  }
  emit(
    pair.walk,
    pair.at,
    'type changed',
    `${describe(pair.prev)} -> ${describe(pair.curr)}`
  );
  return true;
};

const compareRecords = (pair: NodePair): void => {
  compareAnnotations(pair);
  compareDefaults(pair);
  if (compareUndescribed(pair)) {
    return;
  }
  compareStructure(pair);
  // Anything no comparison claimed is a keyword this walk cannot classify.
  for (const key of sortedKeys(pair.prev, pair.curr)) {
    if (!pair.consumed.has(key) && differs(pair, key)) {
      emit(pair.walk, pair.at, 'keyword changed', key);
    }
  }
};

const compareNormalized = (
  walk: Walk,
  prev: ReturnType<typeof normalize>,
  curr: ReturnType<typeof normalize>,
  at: Position
): void => {
  if (prev === OPAQUE || curr === OPAQUE) {
    emit(walk, at, 'changed');
  } else if (prev === NEVER || curr === NEVER) {
    emit(
      walk,
      at,
      prev === NEVER ? 'type widened' : 'type narrowed',
      `${describe(prev === NEVER ? false : prev)} -> ${describe(curr === NEVER ? false : curr)}`
    );
  } else {
    compareRecords({ at, consumed: new Set(), curr, prev, walk });
  }
};

/**
 * Compare two schema nodes. Two nodes that differ always leave at least one
 * finding: when no comparison explains the difference, it is recorded as an
 * unclassified change, which every variance treats as breaking.
 */
const compareNodes = (
  walk: Walk,
  prevNode: unknown,
  currNode: unknown,
  at: Position
): void => {
  if (fingerprint(walk, prevNode) === fingerprint(walk, currNode)) {
    return;
  }
  let prev = normalize(prevNode);
  let curr = normalize(currNode);
  if (isRecord(prev) && isRecord(curr) && describe(prev) === describe(curr)) {
    prev = joinBooleans(prev);
    curr = joinBooleans(curr);
  }
  // `true` and `{}` are the same schema written two ways, and so are
  // `{ type: 'boolean' }` and an enum of both booleans.
  if (
    isRecord(prev) &&
    isRecord(curr) &&
    fingerprint(walk, prev) === fingerprint(walk, curr)
  ) {
    return;
  }
  const before = walk.findings.length;
  compareNormalized(walk, prev, curr, at);
  if (walk.findings.length === before) {
    emit(walk, at, 'changed');
  }
};

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

const capitalize = (text: string): string =>
  `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

const severityOf = (variance: SchemaVariance, finding: Finding): Severity => {
  if (finding.added !== undefined && variance === 'output') {
    return 'info';
  }
  return EFFECT_SEVERITY[variance][finding.effect];
};

const renderAdded = (
  subject: SchemaDiffSubject,
  finding: Finding,
  added: 'optional' | 'required'
): string => {
  const field = `field ${json(finding.path)} added`;
  return subject.variance === 'output'
    ? `${capitalize(subject.label)} ${field}`
    : `${capitalize(added)} ${subject.label} ${field}`;
};

const render = (subject: SchemaDiffSubject, finding: Finding): string => {
  if (finding.added !== undefined) {
    return renderAdded(subject, finding, finding.added);
  }
  const where = finding.path === '' ? 'schema' : `field ${json(finding.path)}`;
  return `${capitalize(subject.label)} ${where} ${finding.phrase}`;
};

/**
 * Compare a saved schema with the current one and classify each difference.
 *
 * A schema declared where none was saved limits the values from then on, and
 * a schema that is removed is breaking. Fields are addressed by path:
 * `filter.tenant` for a nested field, `items[]` for array items and `meta.*`
 * for additional properties.
 *
 * @example
 * ```ts
 * const details = deriveSchemaDiff(
 *   { label: 'output', variance: 'output' },
 *   { properties: { id: { type: 'string' } }, type: 'object' },
 *   { properties: { id: { type: 'number' } }, type: 'object' }
 * );
 * // [{ message: 'Output field "id" type changed: string -> number', severity: 'breaking' }]
 * ```
 */
export const deriveSchemaDiff = (
  subject: SchemaDiffSubject,
  prev: JsonSchema | undefined,
  curr: JsonSchema | undefined
): readonly SchemaDiffDetail[] => {
  const walk = newWalk(subject.variance);
  const root: Position = { path: '', prevRequired: false };
  const stated = prev ?? curr;
  if (prev !== undefined && curr !== undefined) {
    compareNodes(walk, prev, curr, root);
  } else if (isRecord(stated) && isUndescribed(stated)) {
    // Stating nothing about the values is what a missing schema says too.
    compareNodes(walk, prev ?? {}, curr ?? {}, root);
  } else if (stated !== undefined) {
    emit(walk, root, prev === undefined ? 'declared' : 'removed');
  }
  return walk.findings.map((finding) => ({
    message: render(subject, finding),
    severity: severityOf(subject.variance, finding),
  }));
};

// ---------------------------------------------------------------------------
// Reading a rendered detail back
// ---------------------------------------------------------------------------

const QUOTED = String.raw`"(?:[^"\\]|\\.)*"`;
const LABEL = `input|output|entity|payload|layer ${QUOTED} input`;
const ADDED_DETAIL = new RegExp(
  `^(Required|Optional) (?:${LABEL}) field ${QUOTED} added$`,
  'u'
);
const SUBJECT_DETAIL = new RegExp(
  `^(${LABEL}) (?:field ${QUOTED}|schema) (.+)$`,
  'isu'
);

const labelVariance = (label: string): SchemaVariance => {
  const lower = label.toLowerCase();
  if (lower === 'output') {
    return 'output';
  }
  return lower === 'entity' || lower === 'payload' ? 'invariant' : 'input';
};

const phraseSeverity = (
  variance: SchemaVariance,
  phrase: string
): Severity | undefined => {
  if (phrase === 'added') {
    return variance === 'output' ? 'info' : undefined;
  }
  const [head = ''] = phrase.split(': ', 1);
  return Object.hasOwn(PHRASE_EFFECTS, head)
    ? EFFECT_SEVERITY[variance][PHRASE_EFFECTS[head as Phrase]]
    : undefined;
};

/**
 * Recover the severity of one schema detail produced by `deriveTopoGraphDiff`.
 *
 * Returns `undefined` for a detail that does not describe a schema change, so
 * a caller that filters an entry's details can recompute its severity without
 * keeping a second copy of the wording. Strip a `Version N ` prefix first.
 *
 * @example
 * ```ts
 * deriveSchemaDiffDetailSeverity('Output field "status" enum values added: "archived"');
 * // 'breaking'
 * deriveSchemaDiffDetailSeverity('Input field "status" enum values added: "archived"');
 * // 'info'
 * ```
 */
export const deriveSchemaDiffDetailSeverity = (
  detail: string
): Severity | undefined => {
  const added = ADDED_DETAIL.exec(detail);
  if (added !== null) {
    return added[1] === 'Required' ? 'breaking' : 'info';
  }
  const match = SUBJECT_DETAIL.exec(detail);
  return match === null
    ? undefined
    : phraseSeverity(labelVariance(match[1] ?? ''), match[2] ?? '');
};
