// Build (framework-agnostic)
export {
  deriveHttpRoutes,
  type DeriveHttpRoutesOptions,
  type HttpExecutionContext,
  type HttpHeaderSource,
  type HttpLayerInputRendering,
  type HttpRouteDefinition,
  type ResolveHttpPermit,
  type ResolveHttpPermitInput,
} from './build.js';
export { readHttpDryRun } from './dry-run.js';
export {
  HTTP_DEPRECATED_HEADER,
  HTTP_DRY_RUN_HEADER,
  HTTP_DRY_RUN_PARAM,
} from './protocol.js';
export {
  deriveHttpInputSource,
  deriveHttpMethod,
  deriveHttpOperationMethod,
  deriveHttpPath,
  httpMethodByIntent,
} from './method.js';
export type { HttpMethod, HttpOperationMethod, InputSource } from './method.js';
export {
  createFetchHandler,
  createRouteHandler,
  supportsHttpQueryField,
  type CreateFetchHandlerOptions,
  type CreateRouteHandlerOptions,
} from './fetch.js';
export {
  createHttpOAuth,
  type HttpOAuthOptions,
  type HttpOAuthRuntime,
} from './oauth.js';

export {
  createUnmatchedHandler,
  type UnmatchedHandlerOptions,
} from './unmatched.js';

// OpenAPI
export { deriveOpenApiSpec } from './openapi.js';
export type { OpenApiOptions, OpenApiSpec, OpenApiServer } from './openapi.js';
