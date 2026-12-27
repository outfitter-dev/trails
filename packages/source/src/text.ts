/** Shared source-text decoding. */

/**
 * Decode source bytes as UTF-8, or return null when they are not valid UTF-8.
 *
 * A lossy decode replaces unknown bytes, so writing the text back would change
 * parts of the file that no edit touched. Rewrite tooling should leave a file
 * alone when this returns null. A leading byte order mark is kept.
 *
 * @example
 * ```ts
 * decodeSourceText(new TextEncoder().encode('ok')); // 'ok'
 * decodeSourceText(Uint8Array.of(0xe9)); // null
 * ```
 */
export const decodeSourceText = (bytes: Uint8Array): string | null => {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
      bytes
    );
  } catch {
    return null;
  }
};
