/**
 * Default redaction patterns and sensitive key lists.
 *
 * These are used by {@link createRedactor} to strip secrets from strings
 * and object values before they reach logs, traces, or error payloads.
 */

// ---------------------------------------------------------------------------
// Regex patterns that match sensitive values inside arbitrary strings
// ---------------------------------------------------------------------------

// The patterns are assembled from named parts so each rule can be read on its
// own. Every alternative is written to step through a long string once.
//
// The rule for all of them: a value beside a secret name, `Bearer` or `Basic`
// is removed. The only values left in place are the few shapes below that
// framework messages use (a name in a list of scopes, the start of a validation message, a
// noun such as "credential"), and each of those is matched narrowly.

/** Match the letters of `source` in either case inside a case-sensitive pattern. */
const anyCase = (source: string): string =>
  source.replaceAll(/[a-z]/g, (letter) => `[${letter}${letter.toUpperCase()}]`);

/** Names that mark the value beside them as a secret, when they end a key. */
const SECRET_NAME = anyCase(
  '(?:password|passwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|secret[_-]?key|cookie)'
);

/**
 * A key that ends in a secret name: `token`, `access_token`, `clientSecret`,
 * `DB_PASSWORD`, `x-api-key`, with or without quotes. `tokenCount` and `tokens`
 * do not end in one, so they are left alone.
 */
const SECRET_KEY = `(?<![\\w-])["']?[\\w-]*${SECRET_NAME}["']?`;

const QUOTED_VALUE = `"[^"\\\\]*(?:\\\\.[^"\\\\]*)*"|'[^'\\\\]*(?:\\\\.[^'\\\\]*)*'`;

/**
 * A value runs to the next space, comma or semicolon. A quoted one may hold
 * those, and ends at its closing quote or at whatever is attached to it.
 */
const VALUE = `(?:(?:${QUOTED_VALUE})[^\\s,;)\\]}]*|[^\\s,;]+)`;

/**
 * What stands before a scope name: the word `scope` or `scopes`, the names
 * listed ahead of it, and its own first part, as in `Missing scopes:
 * user:read, token:`. The counts are bounded so a long list costs little.
 */
const IN_SCOPE_LIST =
  '(?<=(?<![\\w-])[sS]copes?:? [("\'`]?(?:[^\\s,;]{1,80}, ){0,40}[a-z_:-]{1,80}:)';

/**
 * A scope name, as in `Missing scopes: secret:read, token:read-only`: a name
 * in a list of scopes, the colon with no space on either side, and short lower
 * case words joined by `-`, `_` or `:`, ending where the message goes on.
 * Outside such a list the same shape is a secret, as in `password:hunter`.
 */
const SCOPE_NAME = `${IN_SCOPE_LIST}[a-z]{1,12}(?:[-_:][a-z]{1,12}){0,3}\\.?(?=[\\s,;)\\]}"'\`]|$)`;

/**
 * The start of a validation message for a field with a secret name, as in
 * `token: Invalid input: expected string`: one space, one of the words such
 * messages open with, and a second word. Any other value after `: ` is
 * removed, including one that stands alone (`password: Invalid`).
 */
const MESSAGE_START = ` (?:Expected|Invalid|Too|Unrecognized) [A-Za-z]+(?=[\\s,;:.]|$)`;

const SECRET_KEY_VALUE = new RegExp(
  `${SECRET_KEY}\\s*(?:=|:(?!${SCOPE_NAME}|${MESSAGE_START}))\\s*${VALUE}`,
  'g'
);

/** Nouns that follow `Bearer` or `Basic` in a message about authentication. */
const AUTH_NOUN =
  '(?:authentication|authorization|challenges?|credentials?|gating|headers?|requests?|schemes?|tokens?|verification)\\.?';

/** Patterns `createRedactor` applies to strings unless given others. */
export const DEFAULT_PATTERNS: RegExp[] = [
  // Credit card numbers: 4 groups of 4 digits separated by spaces or dashes
  /\b\d{4}[- ]\d{4}[- ]\d{4}[- ]\d{4}\b/g,

  // SSN: XXX-XX-XXXX
  /\b\d{3}-\d{2}-\d{4}\b/g,

  // Private keys in PEM form, to the end marker or the end of the text
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,

  // Bearer tokens. Whatever follows is removed unless it is one of the nouns
  // above, so "Missing Bearer credential" stays readable.
  new RegExp(
    `[Bb]earer\\s+(?!${AUTH_NOUN}(?![A-Za-z0-9\\-._~+/=]))[A-Za-z0-9\\-._~+/=]{6,}`,
    'g'
  ),

  // Basic auth, with the same exception: "Basic authentication is required".
  new RegExp(
    `[Bb]asic\\s+(?!${AUTH_NOUN}(?![A-Za-z0-9+/=]))[A-Za-z0-9+/=]{8,}`,
    'g'
  ),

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
  'secretKey',
  'authorization',
  'cookie',
  'ssn',
  'creditCard',
  'credit_card',
];
