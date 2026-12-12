import type { TuiStarter } from '@ontrails/tui';
import { text } from 'tui';

import { surface } from './surface.js';

/**
 * Show the derived palette and quit on q for freshly scaffolded TUI apps.
 *
 * @example
 * ```ts
 * await starter(app, { overlays });
 * ```
 */
export const starter: TuiStarter = (graph, options) =>
  surface(graph, {
    ...options,
    keys: (key, _frame, { stop }) => {
      if (key.text !== 'q') {
        return false;
      }
      stop();
      return true;
    },
    view: (frame, { palette }) => {
      const labels = palette.map(({ label }) => label).join(' · ');
      text(frame, 0, 0, graph.name);
      text(frame, 0, 2, labels || 'No trails available');
      text(frame, 0, 4, 'Press q to quit');
    },
  });
