import type { AnyResource } from '@ontrails/core';
import type { DeployRole } from '@ontrails/deploy';

/**
 * Mark a native resource with its deploy role, and as one only Cloudflare can
 * realize. The `deploy` overlay reads both fields.
 */
export const markNativeResource = <Definition extends AnyResource>(
  definition: Definition,
  role: DeployRole
): Definition & { role: DeployRole; targetLocked: 'cloudflare' } =>
  Object.freeze({
    ...definition,
    role,
    targetLocked: 'cloudflare' as const,
  });
