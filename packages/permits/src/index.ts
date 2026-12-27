export {
  authAdapterSchema,
  authErrorSchema,
  type AuthAdapter,
  type AuthError,
} from './adapters/adapter.js';
export {
  createJwtAdapter,
  type JwtAlgorithm,
  type JwtAdapterOptions,
} from './adapters/jwt.js';
export {
  createStaticBearerAdapter,
  type StaticBearerAdapterOptions,
  type StaticBearerPermitOptions,
  type StaticBearerTokenEntry,
} from './adapters/static-bearer.js';
export {
  createTokenCallbackAdapter,
  type TokenCallbackAdapterOptions,
} from './adapters/token-callback.js';
export {
  authResource,
  authResourceConfigSchema,
  type AuthResourceConfig,
} from './auth-resource.js';
export {
  AUTH_RESOURCE_ID,
  resolvePermitFromBearerToken,
  resolvePermitFromInput,
  type ResolvePermitFromInputOptions,
  type ResolvePermitFromBearerTokenOptions,
} from './boundary.js';
export { authVerify } from './trails/auth-verify.js';
export {
  DEFAULT_REFRESH_SKEW_MS,
  createStoredCredentialSource,
  type StoredCredentialSource,
  type StoredCredentialSourceOptions,
} from './login/refresh.js';
export {
  authLogin,
  authLoginHostResource,
  authLoginInputSchema,
  authLoginReceiptSchema,
  getAuthLoginConfiguration,
  type AuthLoginHost,
  type AuthLoginModule,
} from './auth-login.js';
export {
  authLogoutHostResource,
  authLogoutInputSchema,
  authLogoutOutcomeSchema,
  authLogoutReceiptSchema,
  type AuthLogoutHost,
  type AuthLogoutOutcome,
  type AuthLogoutReceipt,
} from './auth-logout.js';
export {
  authStatusCredentialSourceSchema,
  authStatusHostResource,
  authStatusInputSchema,
  authStatusOutputSchema,
  createAuthStatusHost,
  inspectAuthStatus,
  type AuthStatus,
  type AuthStatusCredentialReader,
  type AuthStatusCredentialSource,
  type AuthStatusFlagCredential,
  type AuthStatusHost,
  type AuthStatusWorkloadCredential,
  type CreateAuthStatusHostOptions,
  type InspectAuthStatusOptions,
} from './auth-status.js';
export { PermitError } from './errors.js';
export {
  permitExtractionInputSchema,
  type PermitExtractionInput,
} from './extraction.js';
export {
  hasLaunchCredentials,
  readLaunchCredentials,
  reconcileLaunchPermit,
  type LaunchCredentials,
  type ReadLaunchCredentialsOptions,
  type ReconcileLaunchPermitOptions,
} from './launch-credentials.js';
export { type Permit, getPermit, permitSchema } from './permit.js';
export {
  SYNTHETIC_PERMIT_ID,
  collectDeclaredScopes,
  deriveAssertedKindsPolicy,
  reconcilePermit,
  type AssertedKindsPolicy,
  type CredentialCandidate,
  type InlinePermitCandidate,
  type PermitCandidates,
  type PermitVerifier,
  type ReconcilePermitOptions,
  type SurfacePosture,
  type SyntheticPermitCandidate,
} from './reconcile.js';
export {
  withoutSeededPermit,
  type SurfaceContextFactory,
} from './seeded-permit.js';
export type { PermitActor } from '@ontrails/core';
export { derivePermitIdentityKey } from './identity.js';
export {
  validatePermits,
  type PermitDiagnostic,
  type PermitDiagnosticSeverity,
} from './rules.js';

export {
  deriveProtectedResourceMetadata,
  deriveProtectedResourceMetadataUrl,
  type DeriveProtectedResourceMetadataOptions,
  type DerivedProtectedResourceMetadata,
  type ProtectedResourceMetadata,
} from './oauth-metadata.js';
export {
  renderBearerChallenge,
  renderAuthCacheHeaders,
  type BearerChallengeOptions,
} from './oauth-challenge.js';
export {
  resolveSurfaceAuthorization,
  type ResolveSurfaceAuthorizationOptions,
  type SurfaceAuthorization,
} from './surface-authorization.js';
