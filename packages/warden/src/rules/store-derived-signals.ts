import { getLateBoundSignalRef } from '@ontrails/core';
import type { Topo } from '@ontrails/core';

/**
 * The IDs of the signals a store made for its tables, not ones someone wrote.
 *
 * @remarks
 * Store resources advertise `created`/`updated`/`removed` signals for every
 * table as available capability, named `<resource ID>:<table>.<event>`. Rules
 * about how an author names or uses a signal should leave them alone.
 */
export const collectStoreDerivedSignalIds = (topo: Topo): ReadonlySet<string> =>
  new Set(
    topo
      .listSignals()
      .filter(
        (signal) => getLateBoundSignalRef(signal)?.kind === 'store-derived'
      )
      .map((signal) => signal.id)
  );
