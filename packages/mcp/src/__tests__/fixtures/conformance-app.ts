/**
 * The tools the official MCP conformance suite calls by name.
 *
 * The app is named `test`, so `simple.text` is served as `test_simple_text`.
 */

import {
  blobRefSchema,
  createBlobRef,
  InternalError,
  Result,
  topo,
  trail,
} from '@ontrails/core';
import { z } from 'zod';

const pixel = Uint8Array.fromBase64(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg=='
);

const file = (name: string, mimeType: string, data: Uint8Array) =>
  createBlobRef({ data, mimeType, name, size: data.length });

const shared = {
  input: z.object({}),
  intent: 'read',
  permit: 'public',
} as const;

const simpleText = trail('simple.text', {
  ...shared,
  description: 'Return a line of text',
  implementation: () =>
    Result.ok('This is a simple text response for testing.'),
  output: z.string(),
});

const imageContent = trail('image.content', {
  ...shared,
  description: 'Return an image',
  implementation: () => Result.ok(file('pixel.png', 'image/png', pixel)),
  output: blobRefSchema,
});

const audioContent = trail('audio.content', {
  ...shared,
  description: 'Return a sound file',
  implementation: () =>
    Result.ok(file('tone.wav', 'audio/wav', new Uint8Array(44))),
  output: blobRefSchema,
});

const embeddedResource = trail('embedded.resource', {
  ...shared,
  description: 'Return a file that is neither an image nor audio',
  implementation: () =>
    Result.ok(
      file('note.txt', 'text/plain', new TextEncoder().encode('A short note'))
    ),
  output: blobRefSchema,
});

const multipleContentTypes = trail('multiple.content.types', {
  ...shared,
  description: 'Return text, an image and a file together',
  implementation: () =>
    Result.ok({
      image: file('pixel.png', 'image/png', pixel),
      label: 'Multiple content types test:',
      note: file(
        'note.json',
        'application/json',
        new TextEncoder().encode('{"test":"data"}')
      ),
    }),
  output: z.object({
    image: blobRefSchema,
    label: z.string(),
    note: blobRefSchema,
  }),
});

const errorHandling = trail('error.handling', {
  ...shared,
  description: 'Return an error result',
  implementation: () =>
    Result.err(new InternalError('This tool intentionally returns an error')),
  output: z.string(),
});

const toolWithProgress = trail('tool.with.progress', {
  ...shared,
  description: 'Report progress three times, then finish',
  implementation: async (_input, ctx) => {
    for (const current of [0, 50, 100]) {
      ctx.progress?.({
        current,
        total: 100,
        ts: new Date().toISOString(),
        type: 'progress',
      });
      // The client can drop a report that arrives together with the result.
      await Bun.sleep(10);
    }
    return Result.ok('done');
  },
  output: z.string(),
});

export const conformanceApp = topo('test', {
  audioContent,
  embeddedResource,
  errorHandling,
  imageContent,
  multipleContentTypes,
  simpleText,
  toolWithProgress,
});
