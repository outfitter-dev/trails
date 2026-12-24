import { describe, expect, test } from 'bun:test';

import { decodeSourceText } from '../index.js';

describe('decodeSourceText', () => {
  test('returns text that encodes back to the same bytes', () => {
    const bytes = new TextEncoder().encode('\uFEFFcaf\u00E9 \u{1F97E}\r\n');
    const text = decodeSourceText(bytes);

    expect(text).toStartWith('\uFEFF');
    expect(new TextEncoder().encode(text ?? '')).toEqual(bytes);
  });

  test('returns null for bytes that are not UTF-8', () => {
    expect(decodeSourceText(Buffer.from('caf\u00E9', 'latin1'))).toBeNull();
  });
});
