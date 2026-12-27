/** Warden-private resolution of a name to the trail or signal it stands for. */

import {
  buildFrameworkNamespaceContext,
  extractTrailDefinition,
  getStringValue,
  isStringLiteral,
} from '@ontrails/source';
import type { AstNode } from '@ontrails/source';
import { createDirectBindingResolver } from '../result-provenance-imports.js';
import { unwrapTypeOnly } from './declared-lists.js';

export type ContractIdResolver = (name: string) => string | null;

/**
 * Build a resolver from a module-level name to the ID it stands for: a trail or
 * signal object, or an ID constant, in this file or behind a relative import.
 */
export const createContractIdResolver = (
  ast: AstNode,
  filePath: string,
  kind: 'signal' | 'trail'
): ContractIdResolver => {
  const resolveBinding = createDirectBindingResolver('const-only');
  return (name) => {
    const binding = resolveBinding({ ast, path: filePath }, name);
    const value = unwrapTypeOnly(binding?.node);
    if (!(binding && value)) {
      return null;
    }
    if (isStringLiteral(value)) {
      return getStringValue(value);
    }
    const definition = extractTrailDefinition(
      value,
      buildFrameworkNamespaceContext(binding.module.ast)
    );
    return definition?.kind === kind ? definition.id : null;
  };
};
