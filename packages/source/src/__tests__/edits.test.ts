import { describe, expect, test } from 'bun:test';

import {
  applySourceEdits,
  createSourceEdit,
  validateSourceEdits,
} from '../edits.js';

describe('applySourceEdits', () => {
  test('applies separate edits against the original offsets', () => {
    expect(
      applySourceEdits('const a = 1;', [
        createSourceEdit(10, 11, '2'),
        createSourceEdit(6, 7, 'b'),
      ])
    ).toBe('const b = 2;');
  });

  test('keeps an insertion and a replacement that start at the same offset', () => {
    const insertion = createSourceEdit(0, 0, 'X');
    const replacement = createSourceEdit(0, 1, 'Q');

    expect(applySourceEdits('ab', [insertion, replacement])).toBe('XQb');
    expect(applySourceEdits('ab', [replacement, insertion])).toBe('XQb');
  });

  test('keeps insertions at one offset in the order given', () => {
    expect(
      applySourceEdits('ab', [
        createSourceEdit(1, 1, 'X'),
        createSourceEdit(1, 1, 'Y'),
      ])
    ).toBe('aXYb');
  });

  test('places an insertion at the end of a replaced range after it', () => {
    expect(
      applySourceEdits('ab', [
        createSourceEdit(1, 1, 'X'),
        createSourceEdit(0, 1, 'Q'),
      ])
    ).toBe('QXb');
  });
});

describe('validateSourceEdits', () => {
  test('orders edits by start, then by end', () => {
    expect(
      validateSourceEdits([
        createSourceEdit(0, 1, 'Q'),
        createSourceEdit(0, 0, 'X'),
      ]).map((edit) => edit.replacement)
    ).toEqual(['X', 'Q']);
  });

  test('refuses two replacements of the same text', () => {
    expect(() =>
      validateSourceEdits([
        createSourceEdit(0, 1, 'Q'),
        createSourceEdit(0, 1, 'R'),
      ])
    ).toThrow('Overlapping source edits');
  });

  test('refuses a range outside the source', () => {
    expect(() => validateSourceEdits([createSourceEdit(1, 3, '')], 2)).toThrow(
      'Invalid source edit range 1-3.'
    );
  });
});
