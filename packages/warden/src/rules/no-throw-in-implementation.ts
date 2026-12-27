/**
 * Finds `throw` statements inside `implementation:` function bodies.
 *
 * Uses scope-aware AST walking so throws inside nested callbacks
 * (e.g. `.map()`, `.filter()`, inner helpers) are not attributed to
 * the implementation body itself. ADR-0007 requires this class of false positive
 * to be avoided — only throws in the implementation body scope should be flagged.
 */

import {
  findImplementationBodies,
  findTrailDefinitionsWithForks,
  offsetToLine,
  parse,
  walkScope,
} from '@ontrails/source';
import type { WardenDiagnostic, WardenRule } from './types.js';

export const noThrowInImplementation: WardenRule = {
  check(sourceCode: string, filePath: string): readonly WardenDiagnostic[] {
    const ast = parse(filePath, sourceCode);
    if (!ast) {
      return [];
    }

    const diagnostics: WardenDiagnostic[] = [];

    // Versions can share one named function, so check each function once.
    const bodies = new Set(
      findTrailDefinitionsWithForks(ast).flatMap((definition) =>
        findImplementationBodies(definition.config, ast)
      )
    );
    for (const body of bodies) {
      walkScope(body, (node) => {
        if (node.type === 'ThrowStatement') {
          diagnostics.push({
            filePath,
            line: offsetToLine(sourceCode, node.start),
            message:
              'Do not throw inside the implementation. Use Result.err() instead.',
            rule: 'no-throw-in-implementation',
            severity: 'error',
          });
        }
      });
    }

    return diagnostics;
  },
  description:
    'Disallow throw statements inside implementation bodies. Use Result.err() instead.',
  name: 'no-throw-in-implementation',
  severity: 'error',
};
