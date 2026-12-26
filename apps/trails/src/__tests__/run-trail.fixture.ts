import { executeTrail } from '@ontrails/core';
import type {
  ResourceOverrideMap,
  Result,
  Trail,
  TrailContextInit,
  TrailsError,
} from '@ontrails/core';

import { app } from '../app.js';

const operatorPermit = {
  actors: [],
  id: 'operator-test',
  scopes: [
    'deploy:write',
    'dev:write',
    'project:write',
    'topo:write',
    'version:write',
  ],
};

interface RunTrailOptions extends Partial<TrailContextInit> {
  readonly dryRun?: boolean;
  readonly resources?: ResourceOverrideMap;
}

/**
 * Run an operator trail the way a surface does, so its resources are resolved
 * and a dry run gets their stand-ins. The output keeps the trail's own type.
 */
export const runTrail = async <I, O>(
  trail: Trail<I, O>,
  input: unknown,
  { dryRun = false, resources, ...ctx }: RunTrailOptions = {}
): Promise<Result<O, TrailsError>> =>
  (await executeTrail(trail, input, {
    ctx: { permit: operatorPermit, ...ctx },
    dryRun,
    resources,
    topo: app,
  })) as Result<O, TrailsError>;
