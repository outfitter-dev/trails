import type { TrailContextInit } from '@ontrails/core';

/** A surface's `createContext` factory. */
export type SurfaceContextFactory = () =>
  | TrailContextInit
  | Promise<TrailContextInit>;

const diagnosedFactories = new WeakSet<SurfaceContextFactory>();

/**
 * Wrap a `createContext` factory so the permit it returns is dropped.
 *
 * `createContext` seeds execution context, never identity: a surface admits a
 * permit only through `reconcilePermit`. The rest of the seed (logger,
 * extensions, environment) still applies. The surface's `diagnostic` is logged
 * once per factory, through the seed's own logger; a seed without a logger
 * loses the permit silently.
 *
 * @example
 * ```ts
 * const createContext = withoutSeededPermit(
 *   options.createContext,
 *   'A createContext permit was discarded; use launchCredentials.'
 * );
 * ```
 */
export const withoutSeededPermit = (
  factory: SurfaceContextFactory | undefined,
  diagnostic: string
): SurfaceContextFactory | undefined => {
  if (factory === undefined) {
    return undefined;
  }
  return async () => {
    const { permit, ...seed } = await factory();
    if (
      permit !== undefined &&
      seed.logger !== undefined &&
      !diagnosedFactories.has(factory)
    ) {
      diagnosedFactories.add(factory);
      seed.logger.warn(diagnostic, {
        code: 'seeded_permit_discarded',
        permitId: permit.id,
      });
    }
    return seed;
  };
};
