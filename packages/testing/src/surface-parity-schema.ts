import { z } from 'zod';

/** Assert that a dispatched request fits the schema advertised by its surface. */
export const assertAdvertisedInputAccepted = (
  schema: Readonly<Record<string, unknown>>,
  input: unknown,
  surface: 'cli' | 'http' | 'mcp' | 'rpc',
  trailId: string
): void => {
  let accepted: boolean;
  try {
    accepted = z
      .fromJSONSchema(schema as Parameters<typeof z.fromJSONSchema>[0])
      .safeParse(input).success;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Surface parity: ${surface} advertised an unsupported input schema for "${trailId}": ${message}`,
      { cause: error }
    );
  }
  if (!accepted) {
    throw new Error(
      `Surface parity: ${surface} advertises an input schema that rejects the request for "${trailId}"`
    );
  }
};
