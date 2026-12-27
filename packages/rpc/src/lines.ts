/** The byte for `\n`. */
const NEWLINE = 10;

/** Text no JSON parser accepts; stands in for a line that is not UTF-8. */
const NOT_JSON = '\uFFFD';

/** One line of input, or the point where a line outgrew the limit. */
export type InputLine =
  | { readonly kind: 'line'; readonly text: string }
  | { readonly kind: 'too-large' };

const decodeLine = (
  decoder: TextDecoder,
  chunks: readonly Uint8Array[]
): string => {
  try {
    return decoder.decode(Buffer.concat(chunks));
  } catch {
    // Replacing the bad bytes would change a value inside the message.
    return NOT_JSON;
  }
};

/**
 * Split a byte stream into lines, skipping blank ones.
 *
 * Holds at most `maxBytes` of an unfinished line. Past that it reports
 * `too-large` and stops, because the rest of the line cannot be trusted to be
 * the start of a message. Text after the last newline still counts as a line.
 *
 * @yields Each line in order, then `too-large` at most once.
 */
export const readLines = async function* readLines(
  reader: Pick<ReadableStreamDefaultReader<Uint8Array>, 'read'>,
  maxBytes: number
): AsyncGenerator<InputLine, void> {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let pending: Uint8Array[] = [];
  let pendingBytes = 0;

  for (;;) {
    const { done, value } = await reader.read();
    // An unterminated last line ends where the input does.
    let rest = done ? new Uint8Array([NEWLINE]) : value;
    for (
      let end = rest.indexOf(NEWLINE);
      end !== -1;
      end = rest.indexOf(NEWLINE)
    ) {
      if (pendingBytes + end > maxBytes) {
        yield { kind: 'too-large' };
        return;
      }
      const text = decodeLine(decoder, [...pending, rest.subarray(0, end)]);
      pending = [];
      pendingBytes = 0;
      rest = rest.subarray(end + 1);
      if (text.trim().length > 0) {
        yield { kind: 'line', text };
      }
    }
    if (done) {
      return;
    }
    pending.push(rest);
    pendingBytes += rest.byteLength;
    if (pendingBytes > maxBytes) {
      yield { kind: 'too-large' };
      return;
    }
  }
};
