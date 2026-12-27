import type { Topo } from '@ontrails/core';

import type { TopoAwareWardenRule, WardenDiagnostic } from './types.js';

const RULE_NAME = 'activation-source-id-grammar';
const TOPO_FILE = '<topo>';
const SIGNAL_PREFIX = 'signal.';

const PRINCIPLE =
  'An id carries the kind of a delivery mechanism, such as a schedule, and a signal is named after the event. See "Activation source IDs" in the lexicon.';

const buildDiagnostic = (message: string): WardenDiagnostic => ({
  filePath: TOPO_FILE,
  line: 1,
  message: `${message} ${PRINCIPLE}`,
  rule: RULE_NAME,
  severity: 'error',
});

/**
 * The IDs of the signals someone named. A resource such as a store names its own
 * signals `<resource ID>:<table>.<event>`, so a prefix there belongs to the
 * resource and is not a mistake in the signal.
 */
const collectAuthoredSignalIds = (topo: Topo): readonly string[] => {
  const resourceSignalIds = new Set(
    topo
      .listResources()
      .flatMap((resource) =>
        (resource.signals ?? [])
          .map((signal) => signal.id)
          .filter((id) => id.startsWith(`${resource.id}:`))
      )
  );
  return topo
    .listSignals()
    .map((signal) => signal.id)
    .filter((id) => !resourceSignalIds.has(id));
};

const collectDeliverySources = (
  topo: Topo
): ReadonlyMap<string, { readonly id: string; readonly kind: string }> => {
  const sources = new Map<
    string,
    { readonly id: string; readonly kind: string }
  >();
  for (const trail of topo.list()) {
    for (const { source } of trail.activationSources) {
      if (source.kind !== 'signal') {
        sources.set(`${source.kind}:${source.id}`, source);
      }
    }
  }
  return sources;
};

export const activationSourceIdGrammar: TopoAwareWardenRule = {
  checkTopo: (topo) => [
    ...collectAuthoredSignalIds(topo)
      .filter((id) => id.startsWith(SIGNAL_PREFIX))
      .toSorted()
      .map((id) =>
        buildDiagnostic(
          `Signal id "${id}" must not start with "${SIGNAL_PREFIX}". Rename it to "${id.slice(SIGNAL_PREFIX.length)}".`
        )
      ),
    ...[...collectDeliverySources(topo).values()]
      .filter((source) => !source.id.startsWith(`${source.kind}.`))
      .toSorted((a, b) => a.id.localeCompare(b.id))
      .map((source) =>
        buildDiagnostic(
          `Activation source id "${source.id}" must start with "${source.kind}.". Rename it to "${source.kind}.${source.id}".`
        )
      ),
  ],
  description:
    'Require schedule, webhook and queue ids to start with their kind, and signal ids not to.',
  name: RULE_NAME,
  severity: 'error',
};
