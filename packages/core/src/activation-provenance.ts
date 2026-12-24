import type {
  ActivationSourceKind,
  ActivationSourceMeta,
} from './activation-source.js';

/** Context extension key that holds the current activation provenance. */
export const ACTIVATION_PROVENANCE_KEY =
  '__trails_activation_provenance' as const;

/** The source that activated a trail run, as recorded in its provenance. */
export interface ActivationProvenanceSource {
  readonly cron?: string | undefined;
  readonly id: string;
  readonly kind: ActivationSourceKind;
  readonly meta?: ActivationSourceMeta | undefined;
  readonly producerTrailId?: string | undefined;
  readonly queue?: string | undefined;
  readonly timezone?: string | undefined;
}

/**
 * Record of which source activated a trail run and the fire it belongs to.
 *
 * `parentFireId` is set when another activated run caused this one.
 */
export interface ActivationProvenance {
  readonly fireId: string;
  readonly parentFireId?: string | undefined;
  readonly rootFireId: string;
  readonly source: ActivationProvenanceSource;
}

/** Context fields that `getActivationProvenance` reads. */
export interface ActivationProvenanceCarrier {
  readonly activation?: ActivationProvenance | undefined;
  readonly extensions?: Readonly<Record<string, unknown>> | undefined;
}

const isObjectRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const optionalString = (value: unknown): boolean =>
  value === undefined || typeof value === 'string';

const isActivationProvenanceSource = (
  value: unknown
): value is ActivationProvenanceSource =>
  isObjectRecord(value) &&
  typeof value['id'] === 'string' &&
  typeof value['kind'] === 'string' &&
  optionalString(value['cron']) &&
  optionalString(value['producerTrailId']) &&
  optionalString(value['queue']) &&
  optionalString(value['timezone']) &&
  (value['meta'] === undefined || isObjectRecord(value['meta']));

const isActivationProvenance = (
  value: unknown
): value is ActivationProvenance =>
  isObjectRecord(value) &&
  typeof value['fireId'] === 'string' &&
  optionalString(value['parentFireId']) &&
  typeof value['rootFireId'] === 'string' &&
  isActivationProvenanceSource(value['source']);

/**
 * Return the activation provenance on a context, if it has a valid record.
 *
 * Checks `ctx.activation` first, then the context extensions.
 */
export const getActivationProvenance = (
  ctx: ActivationProvenanceCarrier | undefined
): ActivationProvenance | undefined => {
  if (isActivationProvenance(ctx?.activation)) {
    return ctx.activation;
  }
  const fromExtensions = ctx?.extensions?.[ACTIVATION_PROVENANCE_KEY];
  return isActivationProvenance(fromExtensions) ? fromExtensions : undefined;
};

/** Return a copy of a context with activation provenance attached. */
export const withActivationProvenance = <
  TCtx extends {
    readonly extensions?: Readonly<Record<string, unknown>> | undefined;
  },
>(
  ctx: TCtx,
  activation: ActivationProvenance
): TCtx & { readonly activation: ActivationProvenance } => ({
  ...ctx,
  activation,
  extensions: {
    ...ctx.extensions,
    [ACTIVATION_PROVENANCE_KEY]: activation,
  },
});

/**
 * Build the trace attributes that describe an activation.
 *
 * Returns an empty object when there is no activation.
 */
export const buildActivationProvenanceTraceAttrs = (
  activation: ActivationProvenance | undefined
): Readonly<Record<string, unknown>> => {
  if (activation === undefined) {
    return {};
  }

  const attrs: Record<string, unknown> = {
    'trails.activation.fire_id': activation.fireId,
    'trails.activation.root_fire_id': activation.rootFireId,
    'trails.activation.source.id': activation.source.id,
    'trails.activation.source.kind': activation.source.kind,
  };

  if (activation.parentFireId !== undefined) {
    attrs['trails.activation.parent_fire_id'] = activation.parentFireId;
  }
  if (activation.source.producerTrailId !== undefined) {
    attrs['trails.activation.source.producer_trail.id'] =
      activation.source.producerTrailId;
  }
  if (activation.source.queue !== undefined) {
    attrs['trails.activation.source.queue'] = activation.source.queue;
  }
  if (activation.source.cron !== undefined) {
    attrs['trails.activation.source.cron'] = activation.source.cron;
  }
  if (activation.source.timezone !== undefined) {
    attrs['trails.activation.source.timezone'] = activation.source.timezone;
  }

  return attrs;
};
