/** Read an Error field that may be a getter, which must not break logging. */
const readField = (error: Error, key: 'message' | 'name'): unknown => {
  try {
    return error[key];
  } catch {
    return '[Unreadable]';
  }
};

/**
 * Build a JSON.stringify replacer that:
 *  - serializes BigInt as a decimal string,
 *  - renders an Error as its name, its message, and its own fields,
 *  - replaces functions/symbols with a tagged sentinel,
 *  - breaks circular references with a sentinel rather than throwing.
 *
 * Circular detection tracks the *ancestor path* from root to the current
 * value rather than the set of all previously visited objects. This lets
 * a metadata payload reuse the same nested object in multiple sibling
 * positions (for example `{ a: shared, b: shared }`) without the second
 * occurrence being mislabelled as `[Circular]`. JSON.stringify invokes
 * the replacer with `this` bound to the immediate parent, so we can
 * maintain a path stack by popping entries until the top matches the
 * current parent before deciding whether the new value is on that path.
 *
 * The replacer is created per `JSON.stringify` invocation so the path
 * stack does not leak across log records or between metadata entries.
 */
export const createSafeReplacer = (): ((
  this: unknown,
  key: string,
  value: unknown
) => unknown) => {
  // `source` is the original object; `rendered` is what JSON.stringify walks.
  const path: { rendered: object; source: object }[] = [];
  return function safeReplacer(
    this: unknown,
    _key: string,
    value: unknown
  ): unknown {
    if (typeof value === 'bigint') {
      return value.toString();
    }
    if (typeof value === 'function') {
      return '[Function]';
    }
    if (typeof value === 'symbol') {
      return value.toString();
    }
    if (typeof value !== 'object' || value === null) {
      return value;
    }
    // Pop entries that are no longer ancestors of the current value.
    // JSON.stringify's depth-first walk binds `this` to the immediate
    // parent, so anything above `this` on the stack has been left.
    while (path.length > 0 && path.at(-1)?.rendered !== this) {
      path.pop();
    }
    if (path.some(({ source }) => source === value)) {
      return '[Circular]';
    }
    const rendered =
      value instanceof Error
        ? {
            ...value,
            message: readField(value, 'message'),
            name: readField(value, 'name'),
          }
        : value;
    path.push({ rendered, source: value });
    return rendered;
  };
};
