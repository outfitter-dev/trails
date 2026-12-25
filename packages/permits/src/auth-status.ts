import { PermitError, Result, isPlainObject, resource } from '@ontrails/core';
import type { BasePermit, TrailContext } from '@ontrails/core';
import { z } from 'zod';

import type { AuthResourceConfig } from './auth-resource.js';
import { describeCredentialStorage } from './auth-storage.js';
import type { CredentialKey, StoredCredential } from './credentials/types.js';

/** Source that supplied the active CLI credential. */
export const authStatusCredentialSourceSchema = z.enum([
  'login',
  'environment',
  'flag',
  'launch',
  'workload',
]);

/** Where the active CLI credential came from, such as a login or a flag. */
export type AuthStatusCredentialSource = z.infer<
  typeof authStatusCredentialSourceSchema
>;

/** Input for `auth.status`, which takes no fields. */
export const authStatusInputSchema = z.object({});

/** Structured diagnostic report returned by `auth.status`, never containing raw tokens. */
export const authStatusOutputSchema = z.object({
  audience: z.string().optional(),
  authenticated: z.boolean(),
  cleanupWarning: z.string().optional(),
  clientId: z.string().optional(),
  expired: z.boolean().optional(),
  expiresAt: z.number().optional(),
  fileFallback: z.boolean(),
  hasRefreshToken: z.boolean().optional(),
  issuer: z.string().optional(),
  scopes: z.array(z.string()).readonly(),
  source: authStatusCredentialSourceSchema.optional(),
  sourceDetail: z.string().optional(),
  storage: z.string(),
  storageDetail: z.string(),
  storageError: z.string().optional(),
  subject: z.string().optional(),
  verified: z.boolean().optional(),
});

/** Token-free report on the active CLI credential and where it is stored. */
export type AuthStatus = z.infer<typeof authStatusOutputSchema>;

/** Narrow read-only store capability required for status inspection. */
export interface AuthStatusCredentialReader {
  readonly cleanupError?: PermitError | undefined;
  readonly storage: string;
  get(key: CredentialKey): Promise<StoredCredential | null>;
}

/** Credential admitted for this invocation, from a CLI flag or from the host's launch credentials. */
export interface AuthStatusFlagCredential {
  readonly label: string;
  readonly permit: BasePermit;
}

/** Explicit workload credential details or token supplied by a host or CI environment. */
export interface AuthStatusWorkloadCredential {
  readonly audience?: string | undefined;
  readonly expiresAt?: number | undefined;
  readonly issuer?: string | undefined;
  readonly label?: string | undefined;
  readonly scopes?: readonly string[] | undefined;
  readonly subject?: string | undefined;
  readonly token?: string | undefined;
  readonly verified?: boolean | undefined;
}

/**
 * Auth configuration, credential store and overrides for `inspectAuthStatus`.
 */
export interface InspectAuthStatusOptions {
  readonly appName?: string | undefined;
  readonly auth: AuthResourceConfig;
  readonly credentials: AuthStatusCredentialReader;
  readonly env?: Readonly<Record<string, string | undefined>> | undefined;
  readonly flag?: AuthStatusFlagCredential | undefined;
  /** Identity the host passed in `launchCredentials`; a flag replaces it. */
  readonly launch?: AuthStatusFlagCredential | undefined;
  readonly now?: number | undefined;
  readonly tokenEnvVar?: string | undefined;
  readonly workload?: AuthStatusWorkloadCredential | undefined;
  readonly workloadTokenEnvVar?: string | undefined;
}

/** Host capability for `auth.status`, keeping OS credential imports out of portable apps. */
export interface AuthStatusHost {
  execute(ctx: TrailContext): Promise<Result<AuthStatus, PermitError>>;
}

/**
 * The CLI supplies local credential inspection and store discovery through this port.
 *
 * @example
 * const mock = authStatusHostResource.mock!();
 */
export const authStatusHostResource = resource<AuthStatusHost>(
  'auth.status-host',
  {
    create: () =>
      Result.err(new PermitError('The CLI status host is unavailable.')),
    description: 'Local credential status inspection and store lookup',
    mock: () => ({
      execute: async () =>
        Result.ok({
          authenticated: false,
          fileFallback: false,
          scopes: [],
          storage: 'memory',
          storageDetail: 'in-memory credentials mock',
        }),
    }),
  }
);

interface DecodedJwtClaims {
  readonly actorKind?: string | undefined;
  readonly audience?: string | undefined;
  readonly clientId?: string | undefined;
  readonly expiresAt?: number | undefined;
  readonly issuer?: string | undefined;
  readonly scopes?: readonly string[] | undefined;
  readonly subject?: string | undefined;
}

const nonEmptyString = (value: unknown): string | undefined =>
  typeof value === 'string' && value.length > 0 ? value : undefined;

const base64urlToUtf8 = (segment: string): string => {
  const padded = segment
    .replaceAll('-', '+')
    .replaceAll('_', '/')
    .padEnd(segment.length + ((4 - (segment.length % 4)) % 4), '=');
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.codePointAt(i) ?? 0;
  }
  return new TextDecoder().decode(bytes);
};

const extractScopeList = (
  payload: Readonly<Record<string, unknown>>,
  scopesClaim?: string | undefined
): readonly string[] | undefined => {
  const raw =
    scopesClaim === undefined
      ? (payload['scope'] ?? payload['scopes'])
      : payload[scopesClaim];
  if (typeof raw === 'string') {
    return raw.split(/\s+/).filter(Boolean);
  }
  if (Array.isArray(raw)) {
    return raw.filter(
      (item): item is string => typeof item === 'string' && item.length > 0
    );
  }
  return undefined;
};

const extractAudience = (value: unknown): string | undefined => {
  const single = nonEmptyString(value);
  if (single !== undefined) {
    return single;
  }
  if (Array.isArray(value)) {
    return value.find(
      (entry): entry is string => typeof entry === 'string' && entry.length > 0
    );
  }
  return undefined;
};

/** Decode safe non-secret claims when a token happens to be a 3-segment JWT. */
const decodeJwtClaimsUnsafe = (
  token: string,
  scopesClaim?: string | undefined
): DecodedJwtClaims => {
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(base64urlToUtf8(parts[1]));
    if (!isPlainObject(parsed)) {
      return {};
    }
    const { exp } = parsed;
    const expiresAt =
      typeof exp === 'number' && Number.isFinite(exp) ? exp * 1000 : undefined;
    const { act } = parsed;
    const actorKind = isPlainObject(act)
      ? nonEmptyString(act['kind'])
      : undefined;
    const clientId =
      nonEmptyString(parsed['client_id']) ?? nonEmptyString(parsed['azp']);
    return {
      actorKind,
      audience: extractAudience(parsed['aud']),
      clientId,
      expiresAt,
      issuer: nonEmptyString(parsed['iss']),
      scopes: extractScopeList(parsed, scopesClaim),
      subject: nonEmptyString(parsed['sub']),
    };
  } catch {
    return {};
  }
};

/**
 * When a stored login credential expires: the recorded `expiresAt`, otherwise
 * the access token's JWT `exp` (unverified, for scheduling only). Opaque
 * tokens without a recorded expiry have none.
 */
export const storedCredentialExpiresAt = (
  stored: Pick<StoredCredential, 'accessToken' | 'expiresAt'>
): number | undefined =>
  stored.expiresAt ?? decodeJwtClaimsUnsafe(stored.accessToken).expiresAt;

const topoNameToEnvPrefix = (topoName: string): string => {
  const normalized = topoName.toUpperCase().replaceAll(/[^A-Z0-9]+/g, '_');
  return /^\d/.test(normalized) ? `_${normalized}` : normalized;
};

interface StoreSnapshot {
  readonly cleanupWarning?: string | undefined;
  readonly credential: StoredCredential | null;
  readonly error?: PermitError | undefined;
  readonly fileFallback: boolean;
  readonly storage: string;
  readonly storageDetail: string;
}

const probeCredentialsStore = async (
  credentials: AuthStatusCredentialReader,
  key: CredentialKey
): Promise<StoreSnapshot> => {
  let credential: StoredCredential | null = null;
  let storeError: PermitError | undefined;
  try {
    credential = await credentials.get(key);
  } catch (error) {
    storeError =
      error instanceof PermitError
        ? error
        : new PermitError('Credential storage operation failed', {
            context: { storage: credentials.storage },
          });
  }
  const { storage } = credentials;
  return {
    ...(credentials.cleanupError
      ? { cleanupWarning: credentials.cleanupError.message }
      : {}),
    credential,
    ...(storeError === undefined ? {} : { error: storeError }),
    fileFallback: storage === 'file',
    storage,
    storageDetail: describeCredentialStorage(storage),
  };
};

const withStoreContext = (
  snapshot: StoreSnapshot,
  includeStorageError: boolean
): Pick<
  AuthStatus,
  | 'cleanupWarning'
  | 'fileFallback'
  | 'storage'
  | 'storageDetail'
  | 'storageError'
> => ({
  ...(snapshot.cleanupWarning === undefined
    ? {}
    : { cleanupWarning: snapshot.cleanupWarning }),
  fileFallback: snapshot.fileFallback,
  storage: snapshot.storage,
  storageDetail: snapshot.storageDetail,
  ...(includeStorageError && snapshot.error !== undefined
    ? { storageError: snapshot.error.message }
    : {}),
});

const expirationFlags = (
  expiresAt: number | undefined,
  now: number
): Pick<AuthStatus, 'authenticated' | 'expired'> & {
  readonly expiresAt?: number | undefined;
} => {
  if (expiresAt === undefined) {
    return { authenticated: true };
  }
  const expired = expiresAt <= now;
  return {
    authenticated: !expired,
    expired,
    expiresAt,
  };
};

const inspectAdmittedCredential = (
  source: 'flag' | 'launch',
  admitted: AuthStatusFlagCredential,
  configuredAudience: string,
  snapshot: StoreSnapshot,
  now: number
): AuthStatus => {
  const { permit } = admitted;
  const expiry = expirationFlags(permit.expiresAt, now);
  return {
    audience: configuredAudience,
    ...expiry,
    ...(permit.issuer === undefined ? {} : { issuer: permit.issuer }),
    scopes: [...permit.scopes],
    source,
    sourceDetail: admitted.label,
    ...withStoreContext(snapshot, true),
    subject: permit.id,
    verified: permit.admission?.kind === 'verified',
  };
};

const inspectWorkloadCredential = (
  workload: AuthStatusWorkloadCredential,
  configuredIssuer: string,
  configuredAudience: string,
  scopesClaim: string | undefined,
  snapshot: StoreSnapshot,
  now: number
): AuthStatus => {
  const claims = workload.token
    ? decodeJwtClaimsUnsafe(workload.token, scopesClaim)
    : {};
  const expiresAt = workload.expiresAt ?? claims.expiresAt;
  const expiry = expirationFlags(expiresAt, now);
  const issuer = workload.issuer ?? claims.issuer ?? configuredIssuer;
  const audience = workload.audience ?? claims.audience ?? configuredAudience;
  const subject = workload.subject ?? claims.subject;
  const scopes = workload.scopes ?? claims.scopes ?? [];
  return {
    audience,
    ...expiry,
    ...(claims.clientId === undefined ? {} : { clientId: claims.clientId }),
    issuer,
    scopes: [...scopes],
    source: 'workload',
    sourceDetail: workload.label ?? 'workload',
    ...withStoreContext(snapshot, true),
    ...(subject === undefined ? {} : { subject }),
    verified: workload.verified ?? false,
  };
};

const inspectTokenStringSource = (
  source: 'environment' | 'workload',
  sourceDetail: string,
  token: string,
  configuredIssuer: string,
  configuredAudience: string,
  scopesClaim: string | undefined,
  snapshot: StoreSnapshot,
  now: number
): AuthStatus => {
  const claims = decodeJwtClaimsUnsafe(token, scopesClaim);
  const expiry = expirationFlags(claims.expiresAt, now);
  return {
    audience: claims.audience ?? configuredAudience,
    ...expiry,
    ...(claims.clientId === undefined ? {} : { clientId: claims.clientId }),
    issuer: claims.issuer ?? configuredIssuer,
    scopes: claims.scopes ? [...claims.scopes] : [],
    source,
    sourceDetail,
    ...withStoreContext(snapshot, true),
    ...(claims.subject === undefined ? {} : { subject: claims.subject }),
    verified: false,
  };
};

const inspectAmbientCredential = (
  options: InspectAuthStatusOptions,
  configuredIssuer: string,
  configuredAudience: string,
  scopesClaim: string | undefined,
  snapshot: StoreSnapshot,
  now: number
): AuthStatus | undefined => {
  const env = options.env ?? {};
  const prefix = options.appName
    ? topoNameToEnvPrefix(options.appName)
    : undefined;
  const workloadVar =
    options.workloadTokenEnvVar ??
    (prefix === undefined ? undefined : `${prefix}_WORKLOAD_TOKEN`);
  const tokenVar =
    options.tokenEnvVar ??
    (prefix === undefined ? undefined : `${prefix}_TOKEN`);

  if (options.workload !== undefined) {
    return inspectWorkloadCredential(
      options.workload,
      configuredIssuer,
      configuredAudience,
      scopesClaim,
      snapshot,
      now
    );
  }

  const workloadToken =
    workloadVar === undefined ? undefined : nonEmptyString(env[workloadVar]);
  if (workloadToken !== undefined && workloadVar !== undefined) {
    return inspectTokenStringSource(
      'workload',
      workloadVar,
      workloadToken,
      configuredIssuer,
      configuredAudience,
      scopesClaim,
      snapshot,
      now
    );
  }

  const envToken =
    tokenVar === undefined ? undefined : nonEmptyString(env[tokenVar]);
  if (envToken !== undefined && tokenVar !== undefined) {
    const claims = decodeJwtClaimsUnsafe(envToken, scopesClaim);
    const source: 'environment' | 'workload' =
      claims.actorKind === 'workload' ? 'workload' : 'environment';
    return inspectTokenStringSource(
      source,
      tokenVar,
      envToken,
      configuredIssuer,
      configuredAudience,
      scopesClaim,
      snapshot,
      now
    );
  }

  return undefined;
};

const inspectStoredLoginCredential = (
  stored: StoredCredential,
  configuredIssuer: string,
  configuredAudience: string,
  clientId: string,
  scopesClaim: string | undefined,
  snapshot: StoreSnapshot,
  now: number
): AuthStatus => {
  const claims = decodeJwtClaimsUnsafe(stored.accessToken, scopesClaim);
  const expiresAt = storedCredentialExpiresAt(stored);
  const expiry = expirationFlags(expiresAt, now);
  const scopes = stored.scopes ?? claims.scopes ?? [];
  return {
    audience: configuredAudience,
    ...expiry,
    clientId,
    hasRefreshToken: Boolean(stored.refreshToken),
    issuer: configuredIssuer,
    scopes: [...scopes],
    source: 'login',
    sourceDetail: 'credentials',
    ...withStoreContext(snapshot, false),
    ...(claims.subject === undefined ? {} : { subject: claims.subject }),
    verified: false,
  };
};

/**
 * Inspect the active CLI credential, its source (`login`, `environment`, `flag`,
 * `launch` or `workload`) and the store in use without exposing token values.
 *
 * @example
 * const result = await inspectAuthStatus({ auth, credentials: store });
 */
export const inspectAuthStatus = async (
  options: InspectAuthStatusOptions
): Promise<Result<AuthStatus, PermitError>> => {
  const { auth } = options;
  if (
    auth.adapter !== 'jwt' ||
    !auth.issuer ||
    !auth.audience ||
    !auth.login?.clientId
  ) {
    return Result.err(
      new PermitError(
        'Configure the auth resource with an issuer, audience and public native login client.',
        { context: { code: 'login_not_configured' } }
      )
    );
  }

  const now = options.now ?? Date.now();
  const key: CredentialKey = {
    audience: auth.audience,
    clientId: auth.login.clientId,
    issuer: auth.issuer,
  };
  const snapshot = await probeCredentialsStore(options.credentials, key);

  if (options.flag !== undefined) {
    return Result.ok(
      inspectAdmittedCredential(
        'flag',
        options.flag,
        auth.audience,
        snapshot,
        now
      )
    );
  }
  if (options.launch !== undefined) {
    return Result.ok(
      inspectAdmittedCredential(
        'launch',
        options.launch,
        auth.audience,
        snapshot,
        now
      )
    );
  }

  const ambient = inspectAmbientCredential(
    options,
    auth.issuer,
    auth.audience,
    auth.scopesClaim,
    snapshot,
    now
  );
  if (ambient !== undefined) {
    return Result.ok(ambient);
  }

  if (snapshot.error !== undefined) {
    return Result.err(snapshot.error);
  }

  if (snapshot.credential !== null) {
    return Result.ok(
      inspectStoredLoginCredential(
        snapshot.credential,
        auth.issuer,
        auth.audience,
        auth.login.clientId,
        auth.scopesClaim,
        snapshot,
        now
      )
    );
  }

  return Result.ok({
    audience: auth.audience,
    authenticated: false,
    clientId: auth.login.clientId,
    issuer: auth.issuer,
    scopes: [],
    ...withStoreContext(snapshot, false),
  });
};

/**
 * Options for `createAuthStatusHost`, such as the auth configuration to report.
 * `env` defaults to the environment of the trail context.
 */
export interface CreateAuthStatusHostOptions extends Omit<
  InspectAuthStatusOptions,
  'env'
> {
  readonly env?: Readonly<Record<string, string | undefined>> | undefined;
}

const flagLabelForPermit = (permit: BasePermit): string => {
  if (permit.admission?.kind === 'synthetic') {
    return 'synthetic-permit';
  }
  if (permit.admission?.kind === 'asserted') {
    return '--permit';
  }
  return '--token';
};

/**
 * Bind an explicit `CredentialsStore` (such as `createCredentialsMock()`) into
 * `authStatusHostResource` for tests and custom CLI hosts.
 *
 * @example
 * const host = createAuthStatusHost({ auth, credentials: store });
 */
export const createAuthStatusHost = (
  options: CreateAuthStatusHostOptions
): AuthStatusHost => ({
  execute: async (ctx) =>
    await inspectAuthStatus({
      ...options,
      env: options.env ?? ctx.env,
      flag:
        options.flag ??
        (ctx.permit && options.launch === undefined
          ? {
              label: flagLabelForPermit(ctx.permit),
              permit: ctx.permit,
            }
          : undefined),
    }),
});
