import type * as NodeCrypto from 'node:crypto';

import type { PermitActor } from '@ontrails/core';
import { Result, ValidationError } from '@ontrails/core';

import type { PermitExtractionInput } from '../extraction.js';
import type { Permit } from '../permit.js';
import { permitSchema } from '../permit.js';
import type { AuthAdapter, AuthError } from './adapter.js';

/**
 * Optional permit fields attached when a static Bearer token matches.
 *
 * Defaults `id` to `'static-bearer'`, `actors` to `[]`, and `scopes` to `[]`
 * when omitted so local/private operator endpoints can grant minimal or scoped
 * permits without extra boilerplate.
 *
 * @example
 * ```ts
 * const permit: StaticBearerPermitOptions = {
 *   id: 'operator',
 *   scopes: ['ops:read', 'ops:write'],
 * };
 * ```
 */
export interface StaticBearerPermitOptions {
  readonly actors?: readonly PermitActor[] | undefined;
  readonly expiresAt?: number | undefined;
  readonly id?: string | undefined;
  readonly issuer?: string | undefined;
  readonly metadata?: Readonly<Record<string, unknown>> | undefined;
  readonly roles?: readonly string[] | undefined;
  readonly scopes?: readonly string[] | undefined;
  readonly tenantId?: string | undefined;
}

/**
 * One static Bearer token paired with an optional permit override.
 *
 * @example
 * ```ts
 * const entry: StaticBearerTokenEntry = {
 *   permit: { id: 'operator', scopes: ['ops:read'] },
 *   token: 'op-secret-token',
 * };
 * ```
 */
export interface StaticBearerTokenEntry {
  readonly permit?: StaticBearerPermitOptions | undefined;
  readonly token: string;
}

/**
 * Configuration for {@link createStaticBearerAdapter}.
 *
 * Supply either a single `token` or a non-empty `tokens` list (for token
 * rotation or distinct operator identities). Empty tokens fail construction.
 *
 * @example
 * ```ts
 * const options: StaticBearerAdapterOptions = {
 *   permit: { id: 'operator', scopes: ['ops:read'] },
 *   token: 'op-secret-token',
 * };
 * ```
 */
export type StaticBearerAdapterOptions =
  | {
      readonly permit?: StaticBearerPermitOptions | undefined;
      readonly token: string;
      readonly tokens?: never;
    }
  | {
      readonly permit?: StaticBearerPermitOptions | undefined;
      readonly token?: never;
      readonly tokens: readonly (string | StaticBearerTokenEntry)[];
    };

interface NormalizedStaticTokenEntry {
  readonly permit: Permit;
  readonly token: string;
}

interface PreparedStaticTokenEntry {
  readonly digest: Uint8Array<ArrayBuffer>;
  readonly permit: Permit;
}

const DEFAULT_STATIC_BEARER_PERMIT_ID = 'static-bearer';
const BEARER_HEADER_PREFIX = /^\s*Bearer(?:\s|$)/i;
const BEARER_HEADER_VALUE = /^Bearer +([\u0021-\u007E]+)$/i;
const PRINTABLE_BEARER_TOKEN = /^[\u0021-\u007E]+$/;

const textEncoder = new TextEncoder();

const authErr = (
  code: AuthError['code'],
  message: string
): Result<never, AuthError> => Result.err({ code, message });

const clonePermit = (permit: Permit): Permit => ({
  ...permit,
  actors: permit.actors.map((actor) => ({ ...actor })),
  ...(permit.metadata === undefined
    ? {}
    : { metadata: structuredClone(permit.metadata) }),
  ...(permit.roles === undefined ? {} : { roles: [...permit.roles] }),
  scopes: [...permit.scopes],
});

const buildPermit = (
  options: StaticBearerPermitOptions | undefined
): Permit => {
  const candidate = {
    actors: options?.actors ?? [],
    ...(options?.expiresAt === undefined
      ? {}
      : { expiresAt: options.expiresAt }),
    id: options?.id ?? DEFAULT_STATIC_BEARER_PERMIT_ID,
    ...(options?.issuer === undefined ? {} : { issuer: options.issuer }),
    ...(options?.metadata === undefined ? {} : { metadata: options.metadata }),
    ...(options?.roles === undefined ? {} : { roles: options.roles }),
    scopes: options?.scopes ?? [],
    ...(options?.tenantId === undefined ? {} : { tenantId: options.tenantId }),
  };
  const parsed = permitSchema.safeParse(candidate);
  if (!parsed.success) {
    throw new ValidationError('Invalid static bearer permit configuration', {
      context: { issues: parsed.error.issues },
    });
  }
  return clonePermit(parsed.data);
};

const normalizeTokenEntry = (
  entry: string | StaticBearerTokenEntry,
  fallbackPermit: StaticBearerPermitOptions | undefined
): NormalizedStaticTokenEntry => {
  const token = typeof entry === 'string' ? entry : entry.token;
  const permitOptions =
    typeof entry === 'string'
      ? fallbackPermit
      : (entry.permit ?? fallbackPermit);
  if (typeof token !== 'string' || token.length === 0) {
    throw new ValidationError('Static bearer token must be a non-empty string');
  }
  if (!PRINTABLE_BEARER_TOKEN.test(token)) {
    throw new ValidationError(
      'Static bearer token must contain only printable non-whitespace ASCII characters'
    );
  }
  return {
    permit: buildPermit(permitOptions),
    token,
  };
};

const normalizeOptions = (
  options: StaticBearerAdapterOptions
): readonly NormalizedStaticTokenEntry[] => {
  const rawTokens = 'tokens' in options ? options.tokens : undefined;
  if (rawTokens !== undefined) {
    if (options.token !== undefined) {
      throw new ValidationError(
        'Configure either token or tokens on static bearer adapter, not both'
      );
    }
    if (!Array.isArray(rawTokens) || rawTokens.length === 0) {
      throw new ValidationError(
        'Static bearer adapter requires at least one non-empty token'
      );
    }
    return rawTokens.map((entry) => normalizeTokenEntry(entry, options.permit));
  }
  if (typeof options.token !== 'string') {
    throw new ValidationError(
      'Static bearer adapter requires a non-empty token or tokens list'
    );
  }
  return [normalizeTokenEntry(options.token, options.permit)];
};

/* oxlint-disable no-bitwise -- Constant-time fallback XOR comparison over fixed-length digests. */
const constantTimeXorEqual = (
  left: Uint8Array<ArrayBuffer>,
  right: Uint8Array<ArrayBuffer>
): boolean => {
  if (left.byteLength !== right.byteLength) {
    return false;
  }
  let diff = 0;
  for (let index = 0; index < left.byteLength; index += 1) {
    diff |= (left[index] ?? 0) ^ (right[index] ?? 0);
  }
  return diff === 0;
};
/* oxlint-enable no-bitwise */

const timingSafeBytesEqual = (
  left: Uint8Array<ArrayBuffer>,
  right: Uint8Array<ArrayBuffer>
): boolean => {
  if (left.byteLength !== right.byteLength) {
    return false;
  }
  const proc = (
    globalThis as {
      readonly process?: {
        readonly getBuiltinModule?: (id: string) => unknown;
      };
    }
  ).process;
  const nodeCrypto = proc?.getBuiltinModule?.('node:crypto') as
    | typeof NodeCrypto
    | undefined;
  if (typeof nodeCrypto?.timingSafeEqual === 'function') {
    return nodeCrypto.timingSafeEqual(left, right);
  }
  const subtle = crypto.subtle as {
    readonly timingSafeEqual?: (
      a: ArrayBufferView | ArrayBuffer,
      b: ArrayBufferView | ArrayBuffer
    ) => boolean;
  };
  if (typeof subtle.timingSafeEqual === 'function') {
    return subtle.timingSafeEqual(left, right);
  }
  return constantTimeXorEqual(left, right);
};

const createEphemeralHmacKey = async (): Promise<CryptoKey> => {
  const secret = crypto.getRandomValues(new Uint8Array(32));
  return await crypto.subtle.importKey(
    'raw',
    secret,
    { hash: 'SHA-256', name: 'HMAC' },
    false,
    ['sign']
  );
};

const digestToken = async (
  key: CryptoKey,
  token: string
): Promise<Uint8Array<ArrayBuffer>> => {
  const bytes = textEncoder.encode(token);
  const mac = await crypto.subtle.sign('HMAC', key, bytes);
  return new Uint8Array(mac);
};

const extractPresentedBearerToken = (
  input: PermitExtractionInput
): Result<string | null, AuthError> => {
  let token = input.bearerToken;
  if (
    input.authorization !== undefined &&
    BEARER_HEADER_PREFIX.test(input.authorization)
  ) {
    const match = BEARER_HEADER_VALUE.exec(input.authorization);
    token = match?.[1];
    if (token === undefined) {
      return authErr('invalid_token', 'Malformed Bearer credential');
    }
  }
  if (token === undefined) {
    return Result.ok(null);
  }
  if (token.length === 0) {
    return authErr('invalid_token', 'Selected Bearer credential is empty');
  }
  return Result.ok(token);
};

/**
 * Create a timing-safe static Bearer token auth adapter for private/local endpoints.
 *
 * Compares fixed-length HMAC-SHA256 digests of the presented Bearer token and
 * configured tokens using `crypto.timingSafeEqual` (falling back to Workers'
 * `crypto.subtle.timingSafeEqual` or constant-time byte XOR when `node:crypto`
 * is unavailable). Absence returns `Result.ok(null)`; malformed or unknown
 * Bearer tokens return `invalid_token`.
 *
 * @example
 * ```ts
 * import { createStaticBearerAdapter } from '@ontrails/permits';
 *
 * const adapter = createStaticBearerAdapter({
 *   token: 'operator-secret',
 *   permit: { id: 'operator', scopes: ['ops:read'] },
 * });
 * ```
 */
export const createStaticBearerAdapter = (
  options: StaticBearerAdapterOptions
): AuthAdapter => {
  const entries = normalizeOptions(options);
  let preparedPromise:
    | Promise<{
        readonly entries: readonly PreparedStaticTokenEntry[];
        readonly key: CryptoKey;
      }>
    | undefined;

  const getPrepared = () => {
    preparedPromise ??= (async () => {
      const key = await createEphemeralHmacKey();
      const preparedEntries = await Promise.all(
        entries.map(async (entry) => ({
          digest: await digestToken(key, entry.token),
          permit: entry.permit,
        }))
      );
      return { entries: preparedEntries, key };
    })();
    return preparedPromise;
  };

  return {
    authenticate: async (
      input: PermitExtractionInput
    ): Promise<Result<Permit | null, AuthError>> => {
      const extracted = extractPresentedBearerToken(input);
      if (extracted.isErr()) {
        return extracted;
      }
      if (extracted.value === null) {
        return Result.ok(null);
      }
      const { entries: preparedEntries, key } = await getPrepared();
      const presentedDigest = await digestToken(key, extracted.value);
      let matchedPermit: Permit | undefined;
      for (const entry of preparedEntries) {
        if (
          timingSafeBytesEqual(presentedDigest, entry.digest) &&
          matchedPermit === undefined
        ) {
          matchedPermit = entry.permit;
        }
      }
      if (matchedPermit === undefined) {
        return authErr('invalid_token', 'Invalid bearer token');
      }
      if (
        matchedPermit.expiresAt !== undefined &&
        Date.now() >= matchedPermit.expiresAt
      ) {
        return authErr('invalid_token', 'Static bearer token has expired');
      }
      return Result.ok(clonePermit(matchedPermit));
    },
  };
};
