import type { BasePermit, Result } from '@ontrails/core';

/** Request-local verified admission, passed by the fetch host rather than the wire. */
export const requestAdmission = Symbol('mcp request admission');

export interface McpRequestAdmission {
  readonly [requestAdmission]?: Result<BasePermit | undefined, Error>;
}
