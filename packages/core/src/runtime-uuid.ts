/** Create a UUID with Bun's sortable implementation when the runtime provides it. */
export const createRuntimeUuid = (
  bunRuntime: Pick<typeof Bun, 'randomUUIDv7'> | undefined = typeof Bun ===
  'undefined'
    ? undefined
    : Bun
): string => bunRuntime?.randomUUIDv7() ?? crypto.randomUUID();
