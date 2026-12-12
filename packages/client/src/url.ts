import { Result, ValidationError } from '@ontrails/core';
import type { TrailsError } from '@ontrails/core';

/** Reject credentials and ambiguous request parameters before consulting a credential provider. */
export const resolveTransportUrl = (
  address: string | URL,
  protocol: 'http' | 'ws'
): Result<URL, TrailsError> => {
  let url: URL;
  try {
    url = new URL(address.toString());
  } catch {
    return Result.err(new ValidationError('Invalid client URL'));
  }
  if (url.protocol !== `${protocol}:` && url.protocol !== `${protocol}s:`) {
    return Result.err(
      new ValidationError(`Expected a ${protocol} or ${protocol}s URL`)
    );
  }
  if (url.username || url.password || url.search || url.hash) {
    return Result.err(
      new ValidationError(
        'A client URL cannot contain credentials, a query or a fragment'
      )
    );
  }
  return Result.ok(url);
};
