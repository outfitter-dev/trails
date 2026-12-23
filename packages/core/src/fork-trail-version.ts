import type { AnyTrail, TrailVersionForkEntry } from './trail.js';

/**
 * Build the trail a fork version entry runs as.
 *
 * The fork keeps the trail's identity and takes its own schemas,
 * implementation, composes, resources, detours, and dry-run override.
 */
export const createForkTrailVersion = (
  trail: AnyTrail,
  entry: TrailVersionForkEntry
): AnyTrail => {
  const {
    implementation: _implementation,
    composeInput: _composeInput,
    composes: _composes,
    detours: _detours,
    dryRun: _dryRun,
    input: _input,
    output: _output,
    resources: _resources,
    version: _version,
    versions: _versions,
    ...base
  } = trail;

  return Object.freeze({
    ...base,
    composes: Object.freeze([...(entry.composes ?? [])]),
    detours: Object.freeze([...(entry.detours ?? [])]),
    ...(entry.composeInput === undefined
      ? {}
      : { composeInput: entry.composeInput }),
    ...(entry.dryRun === undefined ? {} : { dryRun: entry.dryRun }),
    implementation: entry.implementation,
    input: entry.input,
    output: entry.output,
    resources: Object.freeze([...(entry.resources ?? [])]),
  }) as AnyTrail;
};
