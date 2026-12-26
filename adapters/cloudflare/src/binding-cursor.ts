import { ValidationError } from '@ontrails/core';
import { z } from 'zod';

const cursorSchema = z.tuple([z.string(), z.string(), z.string().min(1)]);

/** The name of a native binding, as the Worker's `env` holds it. */
export const bindingNameSchema = z.string().min(1);

/**
 * Tie page cursors to one binding and prefix, because native cursors are not.
 * A native binding cannot report its own name, so an unnamed one owns its
 * cursors by client: another Worker instance refuses them.
 */
export const createBindingCursor = (
  role: 'kv' | 'blob',
  binding: string | undefined
) => {
  const owner = binding ?? crypto.randomUUID();
  return {
    decode(cursor: string | undefined, prefix: string): string | undefined {
      if (cursor === undefined) {
        return undefined;
      }
      let decoded: unknown;
      try {
        decoded = JSON.parse(decodeURIComponent(cursor));
      } catch {
        throw new ValidationError(`Invalid Cloudflare ${role} cursor`);
      }
      const parsed = cursorSchema.safeParse(decoded);
      if (
        !parsed.success ||
        parsed.data[0] !== owner ||
        parsed.data[1] !== prefix
      ) {
        throw new ValidationError(
          `Cloudflare ${role} cursor belongs to another binding or prefix query${
            binding === undefined
              ? '. To continue a list in a later request, name the binding with the `binding` option'
              : ''
          }`
        );
      }
      return parsed.data[2];
    },
    encode(prefix: string, nativeCursor: string): string {
      return encodeURIComponent(JSON.stringify([owner, prefix, nativeCursor]));
    },
  };
};
