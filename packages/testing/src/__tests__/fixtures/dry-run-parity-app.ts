/**
 * An app that records each message it posts as one line of a file.
 *
 * Run directly it is a real host, over the CLI or MCP stdio. The parity test
 * also serves the same app over HTTP and MCP Streamable HTTP in process.
 */
import { appendFileSync, existsSync, readFileSync } from 'node:fs';

import { outputModePreset, tokenPreset } from '@ontrails/cli';
import { surface as surfaceCli } from '@ontrails/commander';
import { AuthError, resource, Result, topo, trail } from '@ontrails/core';
import type { BasePermit } from '@ontrails/core';
import { surface as surfaceMcp } from '@ontrails/mcp';
import { z } from 'zod';

interface Outbox {
  readonly post: (text: string) => void;
  readonly posted: () => readonly string[];
}

export const readPosted = (file: string): readonly string[] =>
  existsSync(file) ? readFileSync(file, 'utf8').split('\n').slice(0, -1) : [];

const fileOutbox = (file: string): Outbox => ({
  post: (text) => appendFileSync(file, `${text}\n`),
  posted: () => readPosted(file),
});

const memoryOutbox = (before: () => readonly string[]): Outbox => {
  const staged: string[] = [];
  return {
    post: (text) => {
      staged.push(text);
    },
    posted: () => [...before(), ...staged],
  };
};

const SCOPE = 'message:write';

const input = z.object({ text: z.string() });
const output = z.object({ posted: z.array(z.string()) });

/**
 * A defect to build into `message.post`, so the suite can prove it would notice.
 * `unguarded` drops the permit; `writes-twice` posts again after it answers.
 */
export const faultSchema = z.enum(['unguarded', 'writes-twice']);
export type Fault = z.infer<typeof faultSchema>;

export const createMessageApp = (file: string, fault?: Fault) => {
  const outbox = resource<Outbox>('outbox', {
    create: () => Result.ok(fileOutbox(file)),
    dryRun: (live) => Result.ok({ instance: memoryOutbox(live.posted) }),
    mock: () => memoryOutbox(() => []),
  });
  const pager = resource<Outbox>('pager', {
    create: () => Result.ok(fileOutbox(file)),
    mock: () => memoryOutbox(() => []),
  });

  const post = trail('message.post', {
    implementation: ({ text }, ctx) => {
      const messages = outbox.from(ctx);
      messages.post(text);
      const posted = [...messages.posted()];
      if (fault === 'writes-twice') {
        messages.post(text);
      }
      return Result.ok({ posted });
    },
    input,
    intent: 'write',
    output,
    permit: fault === 'unguarded' ? 'public' : { scopes: [SCOPE] },
    resources: [outbox],
  });

  /** The same post, through a resource that has no dry run. */
  const page = trail('message.page', {
    implementation: ({ text }, ctx) => {
      const messages = pager.from(ctx);
      messages.post(text);
      return Result.ok({ posted: [...messages.posted()] });
    },
    input,
    intent: 'write',
    output,
    permit: { scopes: [SCOPE] },
    resources: [pager],
  });

  return topo('parity', { outbox, page, pager, post });
};

const permits: ReadonlyMap<string, BasePermit> = new Map([
  ['reader', { actors: [], id: 'reader', scopes: ['message:read'] }],
  ['writer', { actors: [], id: 'writer', scopes: [SCOPE] }],
]);

export const verifyToken = (token: string): Result<BasePermit, Error> => {
  const permit = permits.get(token);
  return permit === undefined
    ? Result.err(new AuthError('Unknown token'))
    : Result.ok(permit);
};

export const resolvePermit = (request: {
  readonly bearerToken?: string | undefined;
}): Result<BasePermit | null, Error> =>
  request.bearerToken === undefined
    ? Result.ok(null)
    : verifyToken(request.bearerToken);

if (import.meta.main) {
  const graph = createMessageApp(
    process.env['PARITY_FILE'] ?? '',
    faultSchema.optional().parse(process.env['PARITY_FAULT'])
  );
  const token = process.env['PARITY_TOKEN'];
  await (process.env['PARITY_HOST'] === 'mcp'
    ? surfaceMcp(graph, {
        resolvePermit,
        ...(token === undefined ? {} : { launchCredentials: { token } }),
      })
    : surfaceCli(graph, {
        presets: [outputModePreset(), tokenPreset()],
        resolvePermitFromToken: (request) => verifyToken(request.token),
      }));
}
