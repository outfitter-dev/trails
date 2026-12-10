/**
 * Deprecated compatibility re-exports for runtime overlay resolution.
 *
 * Runtime overlay resolution moved to `@ontrails/core` so CLI and MCP runtime
 * entrypoints do not depend on `@ontrails/adapter-kit`, `@ontrails/source`, or
 * native parser bindings.
 */

/**
 * @deprecated Import `Overlay` from `@ontrails/core` instead.
 */
export type { Overlay } from '@ontrails/core';
/**
 * @deprecated Import `isOverlay` from `@ontrails/core` instead.
 */
export { isOverlay } from '@ontrails/core';
/**
 * @deprecated Import `resolveTrailsOverlays` from `@ontrails/core` instead.
 */
export { resolveTrailsOverlays } from '@ontrails/core';
