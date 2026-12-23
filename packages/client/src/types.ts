import type {
  CliCommandRoute,
  Intent,
  Result,
  TrailsError,
} from '@ontrails/core';

/** Hash evidence from a single app lock. The aggregate includes non-callable entries. */
export interface ClientManifest {
  readonly app: string;
  readonly version: number;
  readonly topoGraphHash: string;
  readonly entries: Readonly<Record<string, string>>;
}

/**
 * Public facts needed to place a request. Credentials stay out of the
 * generated contract, and the server makes every permit decision.
 * `permit: 'public'` copies the lock's declaration that a trail needs no
 * permit, so a transport can call it without attaching a credential.
 */
export interface ClientTrail {
  readonly id: string;
  readonly intent: Intent;
  readonly description?: string | undefined;
  readonly input: Readonly<Record<string, unknown>>;
  readonly output: Readonly<Record<string, unknown>>;
  readonly cli?:
    | {
        readonly path: readonly string[];
        readonly routes?: readonly CliCommandRoute[] | undefined;
      }
    | undefined;
  readonly http?:
    | {
        readonly method: string;
        readonly path: string;
        readonly inputSource: 'query' | 'body';
      }
    | undefined;
  readonly jsonRpc?: true | undefined;
  /** Present only when the lock declares the trail public. */
  readonly permit?: 'public' | undefined;
}

/** Type-only correspondence between current trail IDs, requests and replies. */
export type ClientProcedures = Readonly<
  Record<string, { readonly input: unknown; readonly output: unknown }>
>;

declare const procedures: unique symbol;

/** Generated module boundary. The unique symbol carries types without adding runtime fields. */
export interface ClientContract<T extends ClientProcedures = ClientProcedures> {
  readonly manifest: ClientManifest;
  readonly trails: { readonly [Id in keyof T]: ClientTrail };
  readonly [procedures]?: T;
}

/** A single flattened call, after local eligibility and input checks. */
export interface ClientTransportRequest {
  readonly trail: ClientTrail;
  readonly input: Readonly<Record<string, unknown>>;
  readonly signal?: AbortSignal | undefined;
}

/** Surface-specific wire handling. One request never implies a retry or another page. */
export interface ClientTransport {
  readonly surface: 'http' | 'jsonRpc';
  call(request: ClientTransportRequest): Promise<Result<unknown, TrailsError>>;
}

/** The call signature is independent of the selected wire protocol. */
export interface Client<T extends ClientProcedures> {
  call<Id extends keyof T & string>(
    id: Id,
    input: NoInfer<T[Id]['input']>,
    options?: { readonly signal?: AbortSignal | undefined }
  ): Promise<Result<T[Id]['output'], TrailsError>>;
}
