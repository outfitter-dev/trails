import { Result, topo, trail } from '@ontrails/core';
import { z } from 'zod';

const reportTrail = (id: string, visibility?: 'internal') =>
  trail(id, {
    implementation: () => Result.ok({ ran: id }),
    input: z.object({}),
    output: z.object({ ran: z.string() }),
    ...(visibility === undefined ? {} : { visibility }),
  });

/** `user.purge-all` and `user.purge.all` derive the same export name. */
export const selectionApp = topo('library-selection', {
  audit: reportTrail('user.audit', 'internal'),
  list: reportTrail('user.list'),
  purgeAll: reportTrail('user.purge.all'),
  purgeAllLegacy: reportTrail('user.purge-all'),
});
