import { describe, expect, test } from 'bun:test';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

import {
  ValidationError,
  isOverlay,
  resolveTrailsOverlays,
  surfaceOverlay,
} from '../index.js';
import type { Overlay } from '../index.js';

const validOverlay: Overlay = {
  derive: () => ({ facts: [] }),
  namespace: 'acme',
  schema: z.object({ facts: z.array(z.string()) }).strict(),
};

describe('overlay helpers', () => {
  describe('isOverlay', () => {
    test('accepts a valid overlay and surfaceOverlay()', () => {
      expect(isOverlay(validOverlay)).toBe(true);
      expect(isOverlay(surfaceOverlay({ cli: { ls: 'gear.list' } }))).toBe(
        true
      );
    });

    test('rejects null and malformed candidates', () => {
      expect(isOverlay(null)).toBe(false);
      const { namespace: _namespace, ...withoutNamespace } = validOverlay;
      expect(isOverlay(withoutNamespace)).toBe(false);
      expect(isOverlay({ ...validOverlay, derive: 'nope' })).toBe(false);
      expect(
        isOverlay({
          ...validOverlay,
          schema: { parse: () => ({}) },
        })
      ).toBe(false);
    });
  });

  describe('resolveTrailsOverlays', () => {
    test('returns undefined when trailsOverlays is absent', () => {
      expect(resolveTrailsOverlays({}, './src/app.ts')).toBeUndefined();
    });

    test('returns validated overlays when trailsOverlays is present', () => {
      const overlays = [
        surfaceOverlay({ cli: { ls: 'gear.list' } }),
        validOverlay,
      ];

      expect(
        resolveTrailsOverlays({ trailsOverlays: overlays }, './src/app.ts')
      ).toBe(overlays);
    });

    test('throws a ValidationError naming the source label on invalid exports', () => {
      expect(() =>
        resolveTrailsOverlays({ trailsOverlays: 'bad' }, './src/app.ts')
      ).toThrow(ValidationError);
      expect(() =>
        resolveTrailsOverlays(
          { trailsOverlays: [validOverlay, { namespace: 'broken' }] },
          './src/custom-app.ts'
        )
      ).toThrow('./src/custom-app.ts');
    });
  });

  describe('runtime import graph', () => {
    test('bundling @ontrails/core excludes @ontrails/source and oxc-parser', async () => {
      const entrypoint = fileURLToPath(new URL('../index.ts', import.meta.url));
      const built = await Bun.build({
        entrypoints: [entrypoint],
        format: 'esm',
        metafile: true,
        target: 'bun',
      });

      expect(built.success).toBe(true);
      const inputs = Object.keys(built.metafile.inputs);
      expect(inputs.length).toBeGreaterThan(0);

      for (const forbidden of [
        'packages/source',
        '@ontrails/source',
        'oxc-parser',
        '@oxc-parser/',
        'packages/adapter-kit',
        '@ontrails/adapter-kit',
      ]) {
        expect(inputs.some((input) => input.includes(forbidden))).toBe(false);
      }
    });
  });
});
