/**
 * Redactor — strips sensitive data from strings and objects.
 *
 * @example
 * ```ts
 * const r = createRedactor();
 * r.redact("Authorization: Bearer abc123"); // "Authorization: [REDACTED]"
 * r.redactObject({ password: "s3cret" });   // { password: "[REDACTED]" }
 * ```
 */

import { DEFAULT_PATTERNS, DEFAULT_SENSITIVE_KEYS } from './patterns.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/**
 * Patterns, sensitive keys and replacement text for `createRedactor`.
 *
 * Each setting replaces its default instead of adding to it.
 */
export interface RedactorConfig {
  readonly patterns?: RegExp[];
  readonly sensitiveKeys?: string[];
  readonly replacement?: string;
}

/** Methods that replace sensitive values in strings and objects. */
export interface Redactor {
  /** Replace all pattern matches in a string with the replacement. */
  redact(value: string): string;

  /**
   * Copy `obj` into plain data and redact:
   * 1. Values whose key is a sensitive key or ends with one as whole words,
   *    in any casing style (`token` covers `accessToken` and `access_token`,
   *    and does not cover `tokenCount`).
   * 2. All remaining string values that match a pattern.
   *
   * The copy is made to be read and serialized: dates, URLs and patterns
   * become strings, maps become `[key, value]` entries, sets become arrays,
   * errors become `{ name, message }`, and binary data becomes a size summary.
   * A value that appears more than once is copied each time; only a value
   * that contains itself becomes `"[Circular]"`.
   */
  redactObject<T extends Record<string, unknown>>(obj: T): T;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const resetPatterns = (patterns: RegExp[]): void => {
  for (const p of patterns) {
    p.lastIndex = 0;
  }
};

const applyPatterns = (
  value: string,
  patterns: RegExp[],
  replacement: string
): string => {
  let result = value;
  for (const pattern of patterns) {
    // Reset in case the regex is stateful (global flag)
    pattern.lastIndex = 0;
    result = result.replace(pattern, replacement);
  }
  return result;
};

/** Split a key into its words: `x-api-key`, `apiKey` and `API_KEY` alike. */
const keyWords = (key: string): string[] =>
  (key.match(/[A-Z]+(?![a-z])|[A-Z]?[a-z]+|\d+/g) ?? []).map((word) =>
    word.toLowerCase()
  );

/** The form sensitive keys are compared in: lower case, separators dropped. */
const normalizeKey = (key: string): string => {
  const words = keyWords(key);
  return words.length === 0 ? key.toLowerCase() : words.join('');
};

/**
 * True when `key` is a sensitive key or ends with one as whole words. A key
 * that only starts with or contains one (`tokenCount`, `secretary`) is not.
 */
const isSensitiveKey = (
  key: string | undefined,
  sensitiveKeys: ReadonlySet<string>
): boolean => {
  if (key === undefined) {
    return false;
  }
  if (sensitiveKeys.has(key.toLowerCase())) {
    return true;
  }
  const words = keyWords(key);
  return words.some((_, start) =>
    sensitiveKeys.has(words.slice(start).join(''))
  );
};

interface RedactionPass {
  readonly sensitiveKeys: ReadonlySet<string>;
  readonly patterns: RegExp[];
  readonly replacement: string;
  /** Objects being copied right now. A repeat among them is a real cycle. */
  readonly ancestors: Set<object>;
}

const redactString = (value: string, pass: RedactionPass): string =>
  applyPatterns(value, pass.patterns, pass.replacement);

/**
 * Values with no enumerable fields of their own, which a field-by-field copy
 * would turn into `{}`. Returns `undefined` for anything else.
 */
const renderOpaqueValue = (
  value: object,
  pass: RedactionPass
): string | Record<string, unknown> | undefined => {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? String(value) : value.toISOString();
  }
  if (value instanceof URL) {
    return redactString(value.href, pass);
  }
  if (value instanceof RegExp) {
    return String(value);
  }
  if (value instanceof Error) {
    return { message: redactString(value.message, pass), name: value.name };
  }
  if (ArrayBuffer.isView(value)) {
    return `[${value.constructor.name}: ${value.byteLength.toString()} bytes]`;
  }
  if (value instanceof ArrayBuffer) {
    return `[ArrayBuffer: ${value.byteLength.toString()} bytes]`;
  }
  return undefined;
};

/* oxlint-disable no-use-before-define -- mutual recursion between redactCompound and deepRedact */

const redactEntries = (value: object, pass: RedactionPass): unknown => {
  if (Array.isArray(value)) {
    return value.map((item) => deepRedact(item, pass));
  }
  if (value instanceof Set) {
    return Array.from(value, (item) => deepRedact(item, pass));
  }
  if (value instanceof Map) {
    return Array.from(value, ([key, item]) => [
      deepRedact(key, pass),
      deepRedact(item, pass, typeof key === 'string' ? key : undefined),
    ]);
  }
  const result: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    result[key] = deepRedact(item, pass, key);
  }
  return result;
};

/** Redact a compound value, delegating its members back to deepRedact. */
const redactCompound = (value: object, pass: RedactionPass): unknown => {
  const opaque = renderOpaqueValue(value, pass);
  if (opaque !== undefined) {
    return opaque;
  }
  if (pass.ancestors.has(value)) {
    return '[Circular]';
  }
  pass.ancestors.add(value);
  try {
    return redactEntries(value, pass);
  } finally {
    pass.ancestors.delete(value);
  }
};

const deepRedact = (
  value: unknown,
  pass: RedactionPass,
  currentKey?: string
): unknown => {
  if (isSensitiveKey(currentKey, pass.sensitiveKeys)) {
    return pass.replacement;
  }
  if (typeof value === 'string') {
    return redactString(value, pass);
  }
  if (value !== null && typeof value === 'object') {
    return redactCompound(value, pass);
  }
  return value;
};

/* oxlint-enable no-use-before-define */

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

/**
 * Create a redactor for strings and objects.
 *
 * Without settings, it uses the default patterns and keys and writes
 * `[REDACTED]`.
 */
export const createRedactor = (config?: RedactorConfig): Redactor => {
  const patterns = config?.patterns ?? DEFAULT_PATTERNS;
  const sensitiveKeys = config?.sensitiveKeys ?? DEFAULT_SENSITIVE_KEYS;
  const replacement = config?.replacement ?? '[REDACTED]';

  const sensitiveKeySet = new Set(
    sensitiveKeys.flatMap((key) => [key.toLowerCase(), normalizeKey(key)])
  );

  return {
    redact(value: string): string {
      resetPatterns(patterns);
      return applyPatterns(value, patterns, replacement);
    },

    redactObject<T extends Record<string, unknown>>(obj: T): T {
      resetPatterns(patterns);
      return deepRedact(obj, {
        ancestors: new Set(),
        patterns,
        replacement,
        sensitiveKeys: sensitiveKeySet,
      }) as T;
    },
  };
};
