import type { BasePermit, Result } from '@ontrails/core';

/** Request-local verified admission, passed by the fetch host rather than the wire. */
export const requestAdmission = Symbol('mcp request admission');
export const requestAdmissions = Symbol('mcp HTTP admissions');

export interface McpRequestAdmission {
  readonly [requestAdmission]?: Result<BasePermit | undefined, Error>;
}

export interface McpRequestAdmissions {
  readonly [requestAdmissions]?: ReadonlyMap<
    string | number,
    Result<BasePermit | undefined, Error>
  >;
}
