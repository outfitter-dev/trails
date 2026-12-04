import { Result, ValidationError } from '@ontrails/core';

// RFC 6750 scope-token characters also fit an unescaped quoted URL value.
const OAUTH_TOKEN_PATTERN = /^[\u0021\u0023-\u005B\u005D-\u007E]+$/;

/** Parse a header-safe HTTPS URL without accepting hidden URL normalization. */
export const parseOAuthUrl = (
  value: string,
  description: string
): Result<URL, ValidationError> => {
  if (
    typeof value !== 'string' ||
    !OAUTH_TOKEN_PATTERN.test(value) ||
    value.includes('#')
  ) {
    return Result.err(new ValidationError(`Invalid ${description} URL`));
  }
  try {
    const url = new URL(value);
    if (
      url.protocol !== 'https:' ||
      url.username !== '' ||
      url.password !== '' ||
      (url.href !== value && url.origin !== value)
    ) {
      return Result.err(new ValidationError(`Invalid ${description} URL`));
    }
    return Result.ok(url);
  } catch {
    return Result.err(new ValidationError(`Invalid ${description} URL`));
  }
};

/** RFC 6750 section 3 scope-token grammar; preserve spelling exactly. */
export const deriveOAuthScopes = (
  scopes: readonly string[]
): Result<readonly string[], ValidationError> => {
  if (
    scopes.some(
      (scope) => typeof scope !== 'string' || !OAUTH_TOKEN_PATTERN.test(scope)
    )
  ) {
    return Result.err(new ValidationError('Invalid OAuth scope token'));
  }
  return Result.ok([...new Set(scopes)].toSorted());
};
