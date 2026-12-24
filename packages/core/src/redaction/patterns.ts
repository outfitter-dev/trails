/**
 * Default redaction patterns and sensitive key lists.
 *
 * These are used by {@link createRedactor} to strip secrets from strings
 * and object values before they reach logs, traces, or error payloads.
 */

// ---------------------------------------------------------------------------
// Regex patterns that match sensitive values inside arbitrary strings
// ---------------------------------------------------------------------------

// The key/value pattern is assembled from named parts so each rule can be read
// on its own. Every alternative is written to step through a long string once.

/** Names that mark the value beside them as a secret, when they end a key. */
const SECRET_NAME =
  '(?:password|passwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|cookie)';

/**
 * A key that ends in a secret name: `token`, `access_token`, `clientSecret`,
 * `DB_PASSWORD`, `x-api-key`, with or without quotes. `tokenCount` and `tokens`
 * do not end in one, so they are left alone.
 */
const SECRET_KEY = `(?<![\\w-])["']?[\\w-]*${SECRET_NAME}["']?`;

const QUOTED_VALUE = `"[^"\\\\]*(?:\\\\.[^"\\\\]*)*"|'[^'\\\\]*(?:\\\\.[^'\\\\]*)*'`;

/** After `=` the text is an assignment, so whatever follows is the value. */
const ASSIGNED_VALUE = `(?:${QUOTED_VALUE}|[^\\s,;]+)`;

/**
 * Characters found in prose and scope names. A bare value made only of these
 * (`Invalid`, `read-only`, `write)`, `null}`) is not treated as a credential.
 */
const ORDINARY = `A-Za-z_.:\\-()\\[\\]{}<>!?'"\``;

/**
 * After `:` the text may be prose (`token: Invalid input`) or a scope name
 * (`secret:read`, `token:read-only`), so the value has to look like a
 * credential: quoted, or holding a digit or a symbol that prose and scope
 * names do not use, or at least 20 characters long.
 */
const CREDENTIAL_VALUE = `(?:${QUOTED_VALUE}|(?=[^\\s,;]*[^${ORDINARY}\\s,;])[^\\s,;]+|[^\\s,;]{20,})`;

const SECRET_KEY_VALUE = new RegExp(
  `${SECRET_KEY}\\s*(?:=\\s*(?!=)${ASSIGNED_VALUE}|:\\s*${CREDENTIAL_VALUE})`,
  'gi'
);

/** Patterns `createRedactor` applies to strings unless given others. */
export const DEFAULT_PATTERNS: RegExp[] = [
  // Credit card numbers: 4 groups of 4 digits separated by spaces or dashes
  /\b\d{4}[- ]\d{4}[- ]\d{4}[- ]\d{4}\b/g,

  // SSN: XXX-XX-XXXX
  /\b\d{3}-\d{2}-\d{4}\b/g,

  // Bearer tokens. The value must hold a digit or run to 16 characters, so
  // prose such as "Bearer credential" or "Bearer token" stays readable.
  /\bBearer\s+(?=[A-Za-z0-9\-._~+/=]*\d|[A-Za-z0-9\-._~+/=]{16})[A-Za-z0-9\-._~+/=]{6,}/gi,

  // Basic auth. The value must look encoded (a digit, `+`, `/`, `=`, or a
  // capital inside it), so "Basic authentication" stays readable.
  /\b[Bb]asic\s+(?=[A-Za-z0-9+/]*(?:[0-9+/=]|[a-z][A-Z]))[A-Za-z0-9+/=]{8,}/g,

  // User and password in a URL: scheme://user:password@host
  /(?<=:\/\/)[^\s/:@]*:[^\s/]+(?=@)/g,

  // Key/value secrets embedded in strings
  SECRET_KEY_VALUE,

  // API keys: sk-*, pk_*, sk_* prefixed tokens
  /\b(?:sk-|pk_|sk_)[A-Za-z0-9_-]{8,}\b/g,

  // GitHub tokens: ghp_*, gho_*, ghu_*, ghs_*, ghr_*, github_pat_*
  /\b(?:gh[oprsu]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g,

  // JWT tokens: eyJ... (three base64url segments separated by dots)
  /\beyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g,
];

// ---------------------------------------------------------------------------
// Object keys whose values should always be redacted
// ---------------------------------------------------------------------------

/**
 * Object keys whose values `createRedactor` replaces unless given others.
 *
 * A key is sensitive when it is one of these names or ends with one as whole
 * words, in any casing style: `token` covers `accessToken`, `access_token` and
 * `X-Access-Token`, and does not cover `tokenCount`.
 */
export const DEFAULT_SENSITIVE_KEYS: string[] = [
  'password',
  'passwd',
  'secret',
  'token',
  'apiKey',
  'api_key',
  'accessKey',
  'privateKey',
  'authorization',
  'cookie',
  'ssn',
  'creditCard',
  'credit_card',
];
