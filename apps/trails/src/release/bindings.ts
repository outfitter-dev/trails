/** Allowed values for the `kind` of a release binding. */
export const releaseBindingKindValues = ['native', 'adapter'] as const;
/** Whether a release binding uses the native runtime or adapts another tool. */
export type ReleaseBindingKind = (typeof releaseBindingKindValues)[number];

/** Allowed values for the `placement` of a release binding. */
export const releaseBindingPlacementValues = [
  'same-package',
  'subpath',
  'extracted',
] as const;
/** Where a release binding's code lives relative to the owning package. */
export type ReleaseBindingPlacement =
  (typeof releaseBindingPlacementValues)[number];

/** Release steps that a binding descriptor can declare. */
export const releaseBindingCapabilityValues = [
  'pack-check',
  'publish',
  'registry-preflight',
] as const;
/** A release step that a binding can perform. */
export type ReleaseBindingCapability =
  (typeof releaseBindingCapabilityValues)[number];

/**
 * Metadata for a set of release steps: the tool that runs them and whether
 * Trails owns the boundary.
 */
export interface ReleaseBindingDescriptor {
  readonly boundary: 'foreign' | 'trails-owned';
  readonly capabilities: readonly ReleaseBindingCapability[];
  readonly description: string;
  readonly id: string;
  readonly kind: ReleaseBindingKind;
  readonly placement: ReleaseBindingPlacement;
  readonly runtime: string;
}

/** Descriptor for the Bun binding that packs and validates packages. */
export const nativeBunPackBinding = {
  boundary: 'trails-owned',
  capabilities: ['pack-check'],
  description:
    'Native Bun release binding for Trails-owned package packing and validation.',
  id: 'release.binding.native-bun',
  kind: 'native',
  placement: 'same-package',
  runtime: 'bun',
} satisfies ReleaseBindingDescriptor;

/**
 * @deprecated Use `nativeBunPackBinding`. This alias preserves the exported
 * name while correcting its descriptor to the Bun-owned pack boundary.
 */
export const nativeBunReleaseBinding = Object.freeze({
  ...nativeBunPackBinding,
});

/**
 * Descriptor for the npm binding that publishes packages and checks the npm
 * registry.
 */
export const npmReleaseAdapterBinding = {
  boundary: 'foreign',
  capabilities: ['publish', 'registry-preflight'],
  description:
    'Same-package npm adapter binding for trusted publication, registry preflight, and lockstep recovery.',
  id: 'release.binding.npm',
  kind: 'adapter',
  placement: 'same-package',
  runtime: 'npm',
} satisfies ReleaseBindingDescriptor;
