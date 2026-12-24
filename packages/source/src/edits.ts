/** Shared source-edit helpers. */

import type { SourceEdit } from './nodes.js';

/**
 * Build an edit that replaces the text from `start` up to `end`. Pass the same
 * offset twice to insert without removing anything.
 */
export const createSourceEdit = (
  start: number,
  end: number,
  replacement: string
): SourceEdit => ({ end, replacement, start });

/**
 * Check that edits have valid, non-overlapping ranges and return them in source
 * order. Throws an `Error` naming the first bad range or overlap. Pass
 * `sourceLength` to also reject edits that run past the end.
 */
export const validateSourceEdits = (
  edits: readonly SourceEdit[],
  sourceLength?: number
): readonly SourceEdit[] => {
  // Start, then end: an insertion sorts ahead of a replacement that begins at
  // the same offset, whatever order the caller listed them in.
  const ordered = [...edits].toSorted(
    (left, right) => left.start - right.start || left.end - right.end
  );
  for (let i = 0; i < ordered.length; i += 1) {
    const edit = ordered[i];
    if (!edit) {
      continue;
    }
    if (
      !Number.isSafeInteger(edit.start) ||
      !Number.isSafeInteger(edit.end) ||
      edit.start < 0 ||
      edit.end < edit.start ||
      (sourceLength !== undefined && edit.end > sourceLength)
    ) {
      throw new Error(`Invalid source edit range ${edit.start}-${edit.end}.`);
    }

    const previous = ordered[i - 1];
    if (previous && edit.start < previous.end) {
      throw new Error(
        `Overlapping source edits ${previous.start}-${previous.end} and ${edit.start}-${edit.end}.`
      );
    }
  }

  return ordered;
};

/**
 * Return the source text with every edit applied. All offsets refer to the
 * original text. Throws an `Error` when a range is invalid or two edits
 * overlap.
 */
export const applySourceEdits = (
  sourceCode: string,
  edits: readonly SourceEdit[]
): string => {
  const ordered = validateSourceEdits(edits, sourceCode.length);

  // Every offset refers to the original text, so copy the text between edits
  // and never read an offset from text that an earlier edit already changed.
  let output = '';
  let cursor = 0;
  for (const edit of ordered) {
    output += sourceCode.slice(cursor, edit.start) + edit.replacement;
    cursor = edit.end;
  }
  return output + sourceCode.slice(cursor);
};
