interface RenderBlocksInput {
  /** Rendered content, keyed by block name. */
  readonly blocks: ReadonlyMap<string, string>;
  readonly namespace: string;
  readonly path: string;
  readonly source: string;
}

/**
 * Replace the content between each `<!-- namespace:name:start -->` and
 * `<!-- namespace:name:end -->` pair, leaving the text around it alone.
 *
 * Every rendered block needs exactly one pair and every pair needs a block, so
 * a fact that is added or removed fails here until a page has a place for it.
 */
export const renderBlocks = ({
  blocks,
  namespace,
  path,
  source,
}: RenderBlocksInput): string => {
  const marker = new RegExp(
    `<!-- ${namespace}:([\\w-]+):start -->\\n[\\s\\S]*?<!-- ${namespace}:\\1:end -->`,
    'gu'
  );
  const found = [...source.matchAll(marker)].map(([, name = '']) => name);
  // Counting each marker catches a lost one, which would stretch a pair over
  // the authored text beside it.
  const occurs = (name: string, edge: 'end' | 'start'): number =>
    source.split(`<!-- ${namespace}:${name}:${edge} -->`).length - 1;
  const missing = [...blocks.keys()].filter(
    (name) =>
      !found.includes(name) ||
      occurs(name, 'start') !== 1 ||
      occurs(name, 'end') !== 1
  );
  const unknown = found.filter((name) => !blocks.has(name));
  if (missing.length > 0 || unknown.length > 0) {
    throw new Error(
      [
        `${path} does not match the ${namespace} blocks its owner renders.`,
        ...missing.map(
          (name) => `Needs exactly one ${namespace}:${name} marker pair.`
        ),
        ...unknown.map((name) => `Nothing renders ${namespace}:${name}.`),
      ].join('\n')
    );
  }
  return source.replaceAll(
    marker,
    (_block, name: string) =>
      `<!-- ${namespace}:${name}:start -->\n${blocks.get(name) ?? ''}\n<!-- ${namespace}:${name}:end -->`
  );
};
