import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  DRAFT_ID_PREFIX,
  deriveSafePath,
  Result,
  ValidationError,
} from '@ontrails/core';
import type { Result as TrailsResult } from '@ontrails/core';
import { isWardenSourceScanTarget } from '@ontrails/warden';
import { z } from 'zod';

export const PROJECT_NAME_PATTERN = /^[a-z0-9][a-z0-9._-]*$/u;
export const PROJECT_NAME_MESSAGE =
  'Project name must start with a lowercase letter or digit and contain only lowercase letters, digits, ".", "_", or "-".';

export const TRAIL_ID_PATTERN =
  /^(?:_draft\.)?[a-z][a-z0-9]*(?:\.[a-z][a-z0-9]*)*$/u;
export const TRAIL_ID_MESSAGE =
  'Trail ID must be lowercase dotted segments, optionally prefixed with "_draft.", with each non-draft segment starting with a letter and containing only letters or digits.';

export type PlannedProjectOperation =
  | { readonly kind: 'rename'; readonly from: string; readonly to: string }
  | { readonly kind: 'write'; readonly path: string };

export const plannedProjectOperationSchema = z.discriminatedUnion('kind', [
  z.object({
    from: z.string(),
    kind: z.literal('rename'),
    to: z.string(),
  }),
  z.object({ kind: z.literal('write'), path: z.string() }),
]);

export const validateProjectName = (
  name: string
): TrailsResult<string, ValidationError> =>
  PROJECT_NAME_PATTERN.test(name)
    ? Result.ok(name)
    : Result.err(new ValidationError(PROJECT_NAME_MESSAGE));

export const validateTrailId = (
  trailId: string
): TrailsResult<string, ValidationError> =>
  TRAIL_ID_PATTERN.test(trailId)
    ? Result.ok(trailId)
    : Result.err(new ValidationError(TRAIL_ID_MESSAGE));

export const trailIdToModuleName = (trailId: string): string =>
  trailId.startsWith(DRAFT_ID_PREFIX)
    ? `${DRAFT_ID_PREFIX}${trailId.slice(DRAFT_ID_PREFIX.length).replaceAll('.', '-')}`
    : trailId.replaceAll('.', '-');

export const SCAFFOLD_SOURCE_ID_MESSAGE =
  'Choose an ID whose generated source is not a declaration or test file.';

export const isScaffoldSourceId = (id: string): boolean =>
  isWardenSourceScanTarget(`src/${trailIdToModuleName(id)}.ts`);

export const trailIdToExportName = (trailId: string): string =>
  trailId.replaceAll('.', '_');

export const resolveProjectDir = (
  parentDir: string,
  projectName: string
): TrailsResult<string, Error> => {
  const validated = validateProjectName(projectName);
  if (validated.isErr()) {
    return validated;
  }

  return deriveSafePath(resolve(parentDir), validated.value);
};

export const resolveProjectPath = (
  projectDir: string,
  relativePath: string
): TrailsResult<string, Error> => deriveSafePath(projectDir, relativePath);

export const projectPathExists = (
  projectDir: string,
  pathWithinProject: string
): TrailsResult<boolean, Error> => {
  const target = resolveProjectPath(projectDir, pathWithinProject);
  if (target.isErr()) {
    return target;
  }

  return Result.ok(existsSync(target.value));
};
