/**
 * The local operator permit.
 *
 * Write and destroy trails declare a `packlist:write` scope requirement;
 * every surface entry point (and the test suite) grants this permit, so
 * permit governance holds without any auth UX — the `junction` showcase owns
 * the real permits story. The CLI and MCP take it as a launch credential; the
 * HTTP entry grants it to a caller that presents its bearer token.
 */

export const operatorPermit = {
  actors: [],
  id: 'packlist-operator',
  scopes: ['packlist:write'],
} as const;
