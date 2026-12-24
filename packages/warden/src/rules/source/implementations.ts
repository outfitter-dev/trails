/** Warden-private helpers over resolved trail implementations. */

import { findImplementationBodies } from '@ontrails/source';
import type { AstNode } from '@ontrails/source';

const FUNCTION_TYPES = new Set([
  'ArrowFunctionExpression',
  'FunctionDeclaration',
  'FunctionExpression',
]);

/**
 * Whether a trail names an implementation whose body this file does not show,
 * such as an imported function. Rules cannot claim such a trail never uses
 * something it declares.
 */
export const hasUnseenImplementation = (
  config: AstNode,
  ast: AstNode
): boolean =>
  findImplementationBodies(config, ast).some(
    (body) => !FUNCTION_TYPES.has(body.type)
  );
