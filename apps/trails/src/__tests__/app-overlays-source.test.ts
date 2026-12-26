import { describe, expect, test } from 'bun:test';

import { addOverlaysToSource } from '../trails/app-overlays-source.js';

const overlays = [
  { from: '@ontrails/deploy', name: 'deployOverlay' },
  { from: '@ontrails/cloudflare', name: 'cloudflareOverlay' },
];

const imports = `import { deployOverlay } from '@ontrails/deploy';
import { cloudflareOverlay } from '@ontrails/cloudflare';
`;

const core = "import { topo } from '@ontrails/core';\n";

describe('addOverlaysToSource', () => {
  test('exports the overlays from an app that has none', () => {
    expect(
      addOverlaysToSource(`${core}\nexport const app = topo('a');\n`, overlays)
    ).toBe(
      `${core}${imports}\nexport const app = topo('a');\n\nexport const trailsOverlays = [deployOverlay, cloudflareOverlay];\n`
    );
  });

  test.each([
    ['[]', '[deployOverlay, cloudflareOverlay]'],
    ['[mine]', '[deployOverlay, cloudflareOverlay, mine]'],
    ['[\n  mine,\n]', '[\n  deployOverlay,\n  cloudflareOverlay,\n  mine,\n]'],
    [
      '[mine] as const satisfies readonly unknown[]',
      '[deployOverlay, cloudflareOverlay, mine] as const satisfies readonly unknown[]',
    ],
  ])('puts them first in %p', (before, after) => {
    expect(
      addOverlaysToSource(
        `${core}\nexport const trailsOverlays = ${before};\n`,
        overlays
      )
    ).toBe(`${core}${imports}\nexport const trailsOverlays = ${after};\n`);
  });

  test('does not import a name twice', () => {
    expect(
      addOverlaysToSource(
        `import { deployOverlay } from '@ontrails/deploy';\nexport const trailsOverlays = [];\n`,
        overlays
      )
    ).toBe(
      `${imports}export const trailsOverlays = [deployOverlay, cloudflareOverlay];\n`
    );
  });

  test('uses the local name of an overlay that is already imported', () => {
    const source = `import { cloudflareOverlay as cf } from '@ontrails/cloudflare';
export const trailsOverlays = [];
`;
    expect(addOverlaysToSource(source, overlays)).toContain(
      'trailsOverlays = [deployOverlay, cf];'
    );
  });

  test.each([
    "import { cloudflareOverlay as deployOverlay } from '@ontrails/cloudflare';\nexport const trailsOverlays = [deployOverlay];",
    'const deployOverlay = {};\nexport const trailsOverlays = [deployOverlay];',
    'export const trailsOverlays = createOverlays();',
    "export { trailsOverlays } from './overlays.js';",
    'const trailsOverlays = [];\nexport { trailsOverlays };',
  ])('leaves %p to the owner', (source) => {
    expect(addOverlaysToSource(source, overlays)).toBeUndefined();
  });
});
