import { describe, test, expect } from 'bun:test';

import { DEFAULT_SENSITIVE_KEYS, createRedactor } from '../redaction/index.js';

// ---------------------------------------------------------------------------
// DEFAULT_PATTERNS
// ---------------------------------------------------------------------------

describe('DEFAULT_PATTERNS', () => {
  test('matches credit card numbers', () => {
    const input = 'card: 4111-1111-1111-1111 end';
    const redactor = createRedactor();
    expect(redactor.redact(input)).toBe('card: [REDACTED] end');
  });

  test('matches credit card numbers with spaces', () => {
    const input = 'card: 4111 1111 1111 1111 end';
    const redactor = createRedactor();
    expect(redactor.redact(input)).toBe('card: [REDACTED] end');
  });

  test('matches SSNs', () => {
    const input = 'ssn is 123-45-6789';
    const redactor = createRedactor();
    expect(redactor.redact(input)).toBe('ssn is [REDACTED]');
  });

  test('matches bearer tokens', () => {
    const input = 'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9';
    const redactor = createRedactor();
    expect(redactor.redact(input)).toBe('Authorization: [REDACTED]');
  });

  test('matches basic auth', () => {
    const input = 'Authorization: Basic dXNlcjpwYXNz';
    const redactor = createRedactor();
    expect(redactor.redact(input)).toBe('Authorization: [REDACTED]');
  });

  test('matches API keys with sk- prefix', () => {
    const input = 'key: sk-abc123def456ghi';
    const redactor = createRedactor();
    expect(redactor.redact(input)).toBe('key: [REDACTED]');
  });

  test('matches API keys with pk_ prefix', () => {
    const input = 'key: pk_live_abc123def456';
    const redactor = createRedactor();
    expect(redactor.redact(input)).toBe('key: [REDACTED]');
  });

  test('matches API keys with sk_ prefix', () => {
    const input = 'key: sk_test_abc123def456';
    const redactor = createRedactor();
    expect(redactor.redact(input)).toBe('key: [REDACTED]');
  });

  test('matches JWT tokens', () => {
    const input =
      'jwt: eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abc123def456';
    const redactor = createRedactor();
    expect(redactor.redact(input)).toBe('jwt: [REDACTED]');
  });
});

// ---------------------------------------------------------------------------
// Credential shapes: one table for what is removed and what is left readable
// ---------------------------------------------------------------------------

describe('credential shapes in strings', () => {
  const redactor = createRedactor();

  const removed: readonly (readonly [input: string, expected: string])[] = [
    ['upstream said token=tok_live_9f8a7b', 'upstream said [REDACTED]'],
    ['upstream said id_token=tok_live_9f8a7b', 'upstream said [REDACTED]'],
    ['upstream said access_token=abcdef123456', 'upstream said [REDACTED]'],
    ['refresh_token=zzz', '[REDACTED]'],
    ['oauth error: client_secret=cs_9f8a7b6c', 'oauth error: [REDACTED]'],
    ['oauth error: client_secret: s3cr3t', 'oauth error: [REDACTED]'],
    ['accessToken=abc clientSecret: "x y"', '[REDACTED] [REDACTED]'],
    ['body was {"password":"hunter2-long"}', 'body was {[REDACTED]}'],
    ["password='two words' next", '[REDACTED] next'],
    ['env DB_PASSWORD=Sup3rSecret missing', 'env [REDACTED] missing'],
    ['AWS_SECRET_ACCESS_KEY=abcd', '[REDACTED]'],
    ['GITHUB_TOKEN=ghs_abc', '[REDACTED]'],
    ['x-api-key: 9f8a7b6c5d4e', '[REDACTED]'],
    ['Set-Cookie: sid=abc123; Path=/', '[REDACTED]; Path=/'],
    ['password: P@ssword!', '[REDACTED]'],
    ['password: correcthorsebatterystaple', '[REDACTED]'],
    ['Missing token=secret', 'Missing [REDACTED]'],
    [
      'connect failed: postgres://svc:Sup3rSecret@db.internal:5432/app',
      'connect failed: postgres://[REDACTED]@db.internal:5432/app',
    ],
    [
      'bad credentials for ghp_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789',
      'bad credentials for [REDACTED]',
    ],
    [
      'github_pat_11ABCDEFG0abcdefghijkl_mnopqrstuvwxyz0123456789',
      '[REDACTED]',
    ],
    ['Authorization: Bearer abcdef123456', 'Authorization: [REDACTED]'],
    ['Authorization: bearer abcdef123456', 'Authorization: [REDACTED]'],
    ['Denied Bearer abcdefghijklmnop', 'Denied [REDACTED]'],
    ['token=Bearer abc123', '[REDACTED]'],
    ['Authorization: Basic dXNlcjpwYXNz', 'Authorization: [REDACTED]'],
    // Values that hold only letters or ordinary punctuation
    ['login failed, password: Welcome!', 'login failed, [REDACTED]'],
    ['password: hunter', '[REDACTED]'],
    ['password: Summer', '[REDACTED]'],
    ['password: Summer rain', '[REDACTED] rain'],
    ['password: Invalid', '[REDACTED]'],
    ['apiKey: Required', '[REDACTED]'],
    ['password:\nInvalid input', '[REDACTED] input'],
    ['password:hunter2', '[REDACTED]'],
    ['password:Hunter', '[REDACTED]'],
    ['SECRET_KEY=abc', '[REDACTED]'],
    ['token === undefined', '[REDACTED] undefined'],
    ['Bearer credential=abc', '[REDACTED]'],
    ['Basic validation failed', '[REDACTED] failed'],
    [
      'request token is unavailable (id-token: write)',
      'request token is unavailable ([REDACTED]',
    ],
    ['Password:hunter', '[REDACTED]'],
    // The shape of a scope name, outside a list of scopes
    ['login failed password:hunter', 'login failed [REDACTED]'],
    ['token:abcdef', '[REDACTED]'],
    ['api_key:abcdefgh', '[REDACTED]'],
    ['telescopes: token:abcdef', 'telescopes: [REDACTED]'],
    [
      'Missing scopes: user:read. Sent password:hunter',
      'Missing scopes: user:read. Sent [REDACTED]',
    ],
    // A credential in a list of scopes that is not shaped like a scope name
    [
      'Missing scopes: user:read, token:sEcReT9',
      'Missing scopes: user:read, [REDACTED]',
    ],
    ['password: "hunter', '[REDACTED]'],
    ['password==hunter2', '[REDACTED]'],
    ['password= =hunter2', '[REDACTED]'],
    ['password="ab"cd next', '[REDACTED] next'],
    ['X-Api-Key: AbCdEfGhIjKlMnOp', '[REDACTED]'],
    ['api_key: live_AbCdEfGh', '[REDACTED]'],
    ['apikey: abcdefghijklmnopqrs', '[REDACTED]'],
    ['api_key:abcdefghijklmnopqrstuvwx', '[REDACTED]'],
    ['cookie: session_abcdef', '[REDACTED]'],
    ['Cookie: sid', '[REDACTED]'],
    ['body was {"token": null}', 'body was {[REDACTED]'],
    [
      'upstream 401: {"error":"bad token: sEcReTvAlUe"}',
      'upstream 401: {"error":"bad [REDACTED]',
    ],
    ['Authorization: Bearer AbCdEf-GhIjKl', 'Authorization: [REDACTED]'],
    ['Bearer abc.def.ghi', '[REDACTED]'],
    ['Bearer abcdefgh', '[REDACTED]'],
    ['xBearer abcdefgh', 'x[REDACTED]'],
    ['Basic QUJDQUJDQUJD', '[REDACTED]'],
    ['Basic ABCDEFGHabcdefgh', '[REDACTED]'],
    ['Basic abcdefgh', '[REDACTED]'],
    [
      'privateKey: -----BEGIN RSA PRIVATE KEY-----\nMIIEow\n-----END RSA PRIVATE KEY----- next',
      '[REDACTED] next',
    ],
    ['-----BEGIN PRIVATE KEY-----\nMIIEvQ', '[REDACTED]'],
  ];

  const kept: readonly string[] = [
    // Messages the framework writes about credentials and scopes
    'Missing scopes: secret:read, token:write',
    'Missing scopes: vault:secret:read, token:read-only, cookie:rotate_all',
    'Missing scopes: entity.one:read, *, token:write',
    'Scope (secret:write) is required.',
    'Scope "token:read" on trail "a" does not follow entity:action convention',
    'Missing Bearer credential',
    'Malformed Bearer credential',
    'Missing Bearer token.',
    'HTTP Bearer request was not pre-admitted',
    'Bearer authentication is required',
    'Basic authentication is required',
    // Validation messages for fields that hold a secret
    'token: Invalid input: expected string, received undefined',
    'password: Too small: expected string to have >=8 characters',
    'password: Invalid string: must match pattern /^a+$/',
    'apiKey: Unrecognized key: "extra"',
    'secret: Expected string, received number',
    // Names that only contain a secret word
    'tokenCount=3',
    'token_count: 5',
    'max_tokens=4096',
    'tokens: 12',
    'secrets=3',
    'Trail "secret.read" not found',
    'Provide --api-key or sign in',
    // URLs and times that have a colon but no credentials
    'see https://example.com:8443/path?page=2',
    'mailto:ops@example.com at 10:30:00',
  ];

  test.each(removed)('removes the credential in %p', (input, expected) => {
    expect(redactor.redact(input)).toBe(expected);
  });

  test.each(kept)('leaves %p readable', (input) => {
    expect(redactor.redact(input)).toBe(input);
  });

  // The patterns this package shipped before. Whatever they removed must
  // still be removed; the only strings they changed that may now pass are the
  // messages in `kept`.
  const earlier: readonly RegExp[] = [
    /Bearer\s+[A-Za-z0-9\-._~+/=]{6,}/g,
    /Basic\s+[A-Za-z0-9+/=]{8,}/g,
    /\b(?:password|secret|token|api[_-]?key|cookie)\s*[:=]\s*[^\s,;]+/gi,
  ];

  test.each(removed)(
    'keeps nothing the earlier patterns removed from %p',
    (input) => {
      const output = redactor.redact(input);
      for (const pattern of earlier) {
        for (const match of input.matchAll(pattern)) {
          expect(output).not.toContain(match[0]);
        }
      }
    }
  );
});

describe('sensitive key names', () => {
  const redactor = createRedactor();

  test('matches a key that ends with a sensitive name in any casing style', () => {
    const result = redactor.redactObject({
      AWS_SECRET_ACCESS_KEY: 'k',
      'Proxy-Authorization': 'p',
      accessToken: 'a',
      access_token: 'b',
      apikey: 'c',
      clientSecret: 'd',
      dbPassword: 'e',
      refreshToken: 'f',
      'set-cookie': 'sid=1',
      token: 't',
      'x-api-key': 'g',
    });
    for (const value of Object.values(result)) {
      expect(value).toBe('[REDACTED]');
    }
  });

  test('leaves keys that only start with or contain a sensitive name', () => {
    const input = {
      cookieBanner: 'shown',
      passwordPolicy: 'strict',
      secretary: 'alice',
      tokenCount: 3,
      tokens: 12,
    };
    expect(redactor.redactObject(input)).toEqual(input);
  });

  test('custom keys follow the same word rule', () => {
    const custom = createRedactor({ sensitiveKeys: ['pin'] });
    expect(
      custom.redactObject({ cardPin: '1234', pin: '1234', spinning: 'yes' })
    ).toEqual({ cardPin: '[REDACTED]', pin: '[REDACTED]', spinning: 'yes' });
  });
});

describe('values that are not plain objects', () => {
  const redactor = createRedactor();

  test('keeps dates, URLs and patterns as readable strings', () => {
    const result = redactor.redactObject({
      at: new Date('2026-01-02T03:04:05.000Z'),
      link: new URL('https://svc:Sup3rSecret@example.com/path'),
      never: new Date(Number.NaN),
      shape: /^ab+c$/u,
    });
    expect(result).toEqual({
      at: '2026-01-02T03:04:05.000Z',
      link: 'https://[REDACTED]@example.com/path',
      never: 'Invalid Date',
      shape: '/^ab+c$/u',
    });
  });

  test('redacts a credential inside a pattern', () => {
    const redacted = createRedactor().redactObject({
      pattern: /sk-abcdefgh12345678/u,
    });
    expect(redacted.pattern as unknown).toBe('/[REDACTED]/u');
  });

  test('renders maps and sets as entries and redacts inside them', () => {
    const result = redactor.redactObject({
      headers: new Map<string, unknown>([
        ['accept', 'text/plain'],
        ['authorization', 'Bearer abcdef123456'],
      ]),
      seen: new Set(['a', 'token=abc123']),
    });
    expect(result).toEqual({
      headers: [
        ['accept', 'text/plain'],
        ['authorization', '[REDACTED]'],
      ],
      seen: ['a', '[REDACTED]'],
    });
  });

  test('copies an error by its own fields and leaves its message out', () => {
    const failure = Object.assign(new TypeError('driver said pw is hunter'), {
      code: 'E1',
    });
    expect(redactor.redactObject({ failure })).toEqual({
      failure: { code: 'E1' },
    });
  });

  test('summarises binary data instead of spreading it into keys', () => {
    expect(redactor.redactObject({ body: new Uint8Array([1, 2, 3]) })).toEqual({
      body: '[Uint8Array: 3 bytes]',
    });
  });

  test('a value used twice is not reported as circular', () => {
    const shared = { id: 'req-1' };
    expect(
      redactor.redactObject({ first: shared, list: [shared], second: shared })
    ).toEqual({
      first: { id: 'req-1' },
      list: [{ id: 'req-1' }],
      second: { id: 'req-1' },
    });
  });

  test('a real cycle is still cut', () => {
    const node: Record<string, unknown> = { id: 'a' };
    node['self'] = node;
    node['list'] = [node];
    expect(redactor.redactObject(node)).toEqual({
      id: 'a',
      list: ['[Circular]'],
      self: '[Circular]',
    });
  });
});

// ---------------------------------------------------------------------------
// DEFAULT_SENSITIVE_KEYS
// ---------------------------------------------------------------------------

describe('DEFAULT_SENSITIVE_KEYS', () => {
  test('includes expected keys', () => {
    const expected = [
      'password',
      'secret',
      'token',
      'apiKey',
      'api_key',
      'authorization',
      'cookie',
      'ssn',
      'creditCard',
      'credit_card',
    ];
    for (const key of expected) {
      expect(DEFAULT_SENSITIVE_KEYS).toContain(key);
    }
  });
});

// ---------------------------------------------------------------------------
// createRedactor().redact()
// ---------------------------------------------------------------------------

describe('createRedactor().redact()', () => {
  test('replaces all matching patterns in a string', () => {
    const redactor = createRedactor();
    const input = 'cc: 4111-1111-1111-1111 ssn: 123-45-6789';
    const result = redactor.redact(input);
    expect(result).toBe('cc: [REDACTED] ssn: [REDACTED]');
  });

  test('returns string unchanged when no patterns match', () => {
    const redactor = createRedactor();
    const input = 'just a normal string';
    expect(redactor.redact(input)).toBe('just a normal string');
  });

  test('works correctly when called multiple times (regex lastIndex reset)', () => {
    const redactor = createRedactor();
    const input = 'key: sk-abc123def456ghi';
    expect(redactor.redact(input)).toBe('key: [REDACTED]');
    expect(redactor.redact(input)).toBe('key: [REDACTED]');
  });
});

// ---------------------------------------------------------------------------
// createRedactor().redactObject()
// ---------------------------------------------------------------------------

describe('createRedactor().redactObject()', () => {
  test('redacts values for sensitive keys', () => {
    const redactor = createRedactor();
    const obj = { password: 's3cret', username: 'alice' };
    const result = redactor.redactObject(obj);
    expect(result.password).toBe('[REDACTED]');
    expect(result.username).toBe('alice');
  });

  test('matches sensitive keys case-insensitively', () => {
    const redactor = createRedactor();
    const obj = { Authorization: 'Bearer xyz', PASSWORD: 's3cret' };
    const result = redactor.redactObject(obj);
    expect(result.PASSWORD).toBe('[REDACTED]');
    expect(result.Authorization).toBe('[REDACTED]');
  });

  test('applies pattern matching to non-sensitive string values', () => {
    const redactor = createRedactor();
    const obj = { message: 'card 4111-1111-1111-1111 found' };
    const result = redactor.redactObject(obj);
    expect(result.message).toBe('card [REDACTED] found');
  });

  test('does not modify the original object', () => {
    const redactor = createRedactor();
    const obj = { password: 's3cret' };
    redactor.redactObject(obj);
    expect(obj.password).toBe('s3cret');
  });

  test('preserves non-string values', () => {
    const redactor = createRedactor();
    const obj = { count: 42, enabled: true, tags: null as unknown };
    const result = redactor.redactObject(obj);
    expect(result.count).toBe(42);
    expect(result.enabled).toBe(true);
    expect(result.tags).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Nested objects
// ---------------------------------------------------------------------------

describe('nested objects', () => {
  test('redacts deeply nested sensitive keys', () => {
    const redactor = createRedactor();
    const obj = {
      user: {
        credentials: {
          password: 's3cret',
          token: 'tok_abc123',
        },
        name: 'alice',
      },
    };
    const result = redactor.redactObject(obj);
    expect(result.user.name).toBe('alice');
    expect(result.user.credentials.password).toBe('[REDACTED]');
    expect(result.user.credentials.token).toBe('[REDACTED]');
  });

  test('redacts values inside arrays', () => {
    const redactor = createRedactor();
    const obj = {
      headers: [
        { key: 'Authorization', value: 'Bearer abc123' },
        { key: 'Content-Type', value: 'application/json' },
      ],
    };
    const result = redactor.redactObject(obj);
    expect(result.headers).toHaveLength(2);
    expect(result.headers[0]?.value).toBe('[REDACTED]');
    expect(result.headers[1]?.value).toBe('application/json');
  });

  test('handles deeply nested pattern matches', () => {
    const redactor = createRedactor();
    const obj = {
      data: {
        nested: {
          info: 'ssn: 123-45-6789',
        },
      },
    };
    const result = redactor.redactObject(obj);
    expect(result.data.nested.info).toBe('ssn: [REDACTED]');
  });
});

// ---------------------------------------------------------------------------
// Custom config
// ---------------------------------------------------------------------------

describe('custom config', () => {
  test('custom patterns work', () => {
    const redactor = createRedactor({
      patterns: [/secret-\w+/g],
    });
    expect(redactor.redact('found secret-banana here')).toBe(
      'found [REDACTED] here'
    );
    // Default patterns should not apply
    expect(redactor.redact('4111-1111-1111-1111')).toBe('4111-1111-1111-1111');
  });

  test('custom replacement string works', () => {
    const redactor = createRedactor({ replacement: '***' });
    const obj = { password: 's3cret' };
    const result = redactor.redactObject(obj);
    expect(result.password).toBe('***');
  });

  test('custom sensitive keys work', () => {
    const redactor = createRedactor({
      sensitiveKeys: ['myCustomKey'],
    });
    const obj = { myCustomKey: 'hidden', password: 'visible' };
    const result = redactor.redactObject(obj);
    expect(result.myCustomKey).toBe('[REDACTED]');
    // "password" is not in custom keys, so not redacted by key match
    expect(result.password).toBe('visible');
  });
});
