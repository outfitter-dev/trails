import type { ActivationSourceKind, Overlay, Topo } from '@ontrails/core';
import { checkDeployTriggers } from '@ontrails/deploy';

import type { TopoAwareWardenRule, WardenDiagnostic } from './types.js';

const RULE_NAME = 'unmaterialized-activation-source';
const TOPO_FILE = '<topo>';

const MATERIALIZED_SOURCE_KINDS = new Set<ActivationSourceKind>([
  'queue',
  'schedule',
  'signal',
  'webhook',
]);

const PENDING_SOURCE_KINDS = new Set<ActivationSourceKind>();

interface SourceConsumers {
  readonly id: string;
  readonly kind: ActivationSourceKind;
  readonly key: string;
  readonly trailIds: readonly string[];
}

const sourceKey = (kind: ActivationSourceKind, id: string): string =>
  `${kind}:${id}`;

const sortedUnique = (values: Iterable<string>): readonly string[] =>
  [...new Set(values)].toSorted();

const collectSourceConsumers = (topo: Topo): readonly SourceConsumers[] => {
  const consumersBySource = new Map<
    string,
    {
      readonly id: string;
      readonly kind: ActivationSourceKind;
      readonly trailIds: Set<string>;
    }
  >();

  for (const trail of topo.list()) {
    for (const activation of trail.activationSources) {
      const key = sourceKey(activation.source.kind, activation.source.id);
      const current =
        consumersBySource.get(key) ??
        ({
          id: activation.source.id,
          kind: activation.source.kind,
          trailIds: new Set<string>(),
        } as const);
      current.trailIds.add(trail.id);
      consumersBySource.set(key, current);
    }
  }

  return [...consumersBySource.entries()]
    .map(([key, source]) => ({
      id: source.id,
      key,
      kind: source.kind,
      trailIds: sortedUnique(source.trailIds),
    }))
    .toSorted((a, b) => a.key.localeCompare(b.key));
};

const isUnmaterialized = (kind: ActivationSourceKind): boolean =>
  PENDING_SOURCE_KINDS.has(kind) && !MATERIALIZED_SOURCE_KINDS.has(kind);

const buildDiagnostic = (source: SourceConsumers): WardenDiagnostic => ({
  filePath: TOPO_FILE,
  line: 1,
  message: `Activation source "${source.id}" of kind "${source.kind}" activates trail${source.trailIds.length === 1 ? '' : 's'} ${source.trailIds.map((id) => `"${id}"`).join(', ')} but no built-in materializer is available in this stack. Add the materializer before relying on runtime delivery, or defer the source declaration until the materializer lands.`,
  rule: RULE_NAME,
  severity: 'warn',
});

/** What the app's own deploy providers say they cannot run. */
const buildProviderDiagnostics = (
  topo: Topo,
  overlays: readonly Overlay[]
): readonly WardenDiagnostic[] => {
  // The caller reports a throw as this rule failing, so an app whose provider
  // cannot be asked never looks clean.
  const messages = checkDeployTriggers(topo, overlays)
    .unwrap()
    .filter(({ finding }) => finding.severity === 'error')
    .map(
      ({ finding, provider }) =>
        `${finding.message} The app deploys to "${provider}", where this source would not activate its trails as declared.`
    );
  // One source can activate several trails, and one report covers them all.
  return [...new Set(messages)].map((message) => ({
    filePath: TOPO_FILE,
    line: 1,
    message,
    rule: RULE_NAME,
    severity: 'warn',
  }));
};

export const unmaterializedActivationSource: TopoAwareWardenRule = {
  checkTopo: (topo, context) => [
    ...collectSourceConsumers(topo)
      .filter((source) => isUnmaterialized(source.kind))
      .map((source) => buildDiagnostic(source)),
    ...buildProviderDiagnostics(topo, context?.overlays ?? []),
  ],
  description:
    "Warn when a declared activation source has no runtime materializer, or when the app's deploy provider cannot run it.",
  name: RULE_NAME,
  severity: 'warn',
};
