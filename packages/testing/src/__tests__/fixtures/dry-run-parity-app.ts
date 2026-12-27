/**
 * An app that records each message it posts as one line of a file.
 *
 * Run directly it is a real host, over the CLI or MCP stdio. The parity test
 * also serves the same app over HTTP and MCP Streamable HTTP in process.
 */
import { appendFileSync, existsSync, readFileSync } from 'node:fs';

import { outputModePreset, tokenPreset } from '@ontrails/cli';
import { surface as surfaceCli } from '@ontrails/commander';
import {
  AuthError,
  ConflictError,
  NetworkError,
  resource,
  Result,
  signal,
  topo,
  trail,
} from '@ontrails/core';
import type { BasePermit, TrailContext } from '@ontrails/core';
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

  const send = (text: string, ctx: TrailContext) => {
    const messages = outbox.from(ctx);
    messages.post(text);
    return Result.ok({ posted: [...messages.posted()] });
  };
  const base = {
    implementation: ({ text }: z.infer<typeof input>, ctx: TrailContext) =>
      send(text, ctx),
    input,
    intent: 'write',
    output,
    permit: { scopes: [SCOPE] },
    resources: [outbox],
  } as const;

  /** Posting from a read is wrong; it makes a read's dry run observable. */
  const list = trail('message.list', { ...base, intent: 'read' });
  const clear = trail('message.clear', { ...base, intent: 'destroy' });
  const broadcast = trail('message.broadcast', {
    ...base,
    permit: { scopes: [SCOPE, 'message:broadcast'] },
  });
  const note = trail('message.note', {
    implementation: base.implementation,
    input,
    output,
    resources: [outbox],
  });

  /** Writes around its resources, so it has to honor `ctx.dryRun` itself. */
  const draft = trail('message.draft', {
    ...base,
    dryRun: true,
    implementation: ({ text }, ctx) => {
      if (ctx.dryRun !== true) {
        fileOutbox(file).post(text);
      }
      return Result.ok({ posted: [text] });
    },
    resources: [],
  });
  /** The same, without saying that it can. */
  const fax = trail('message.fax', {
    ...base,
    implementation: ({ text }) => {
      fileOutbox(file).post(text);
      return Result.ok({ posted: [text] });
    },
    resources: [],
  });
  const seal = trail('message.seal', { ...base, dryRun: false });

  /** Anyone may call it, but the trail it composes still needs its scope. */
  const forward = trail('message.forward', {
    ...base,
    composes: [post],
    implementation: async ({ text }, ctx) => {
      const sent = await ctx.compose(post, { text });
      return sent.isErr() ? sent : send(`forwarded ${text}`, ctx);
    },
    permit: 'public',
  });
  const escalate = trail('message.escalate', {
    ...base,
    composes: [page],
    implementation: async ({ text }, ctx) => {
      const sent = send(text, ctx);
      const paged = await ctx.compose(page, { text: `paged ${text}` });
      return paged.isErr() ? paged : sent;
    },
  });

  const published = signal('message.published', { payload: input });
  const publish = trail('message.publish', {
    ...base,
    fires: [published],
    implementation: async ({ text }, ctx) => {
      const sent = send(text, ctx);
      await ctx.fire?.(published, { text });
      return sent;
    },
  });
  const archive = trail('message.archive', {
    ...base,
    implementation: ({ text }, ctx) => send(`archived ${text}`, ctx),
    on: [published],
    visibility: 'internal',
  });

  const bounce = trail('message.bounce', {
    ...base,
    implementation: ({ text }, ctx) => {
      send(text, ctx);
      return Result.err(new ConflictError('Bounced'));
    },
  });
  const resend = trail('message.resend', {
    ...base,
    detours: [
      {
        on: NetworkError,
        recover: async ({ input: { text } }, ctx) =>
          send(`resent ${text}`, ctx),
      },
    ],
    implementation: ({ text }, ctx) => {
      send(text, ctx);
      return Result.err(new NetworkError('Lost'));
    },
  });

  const edit = trail('message.edit', {
    ...base,
    version: 2,
    versions: {
      1: {
        implementation: (value, ctx) =>
          send(`first ${input.parse(value).text}`, ctx),
        input,
        output,
        resources: [outbox],
      },
    },
  });
  /** `dryRun` is ordinary input here, so the call is always a live one. */
  const plan = trail('message.plan', {
    ...base,
    implementation: ({ dryRun, text }, ctx) =>
      send(`${text} ${String(dryRun)}`, ctx),
    input: input.extend({ dryRun: z.boolean().default(false) }),
  });

  return topo('parity', {
    archive,
    bounce,
    broadcast,
    clear,
    draft,
    edit,
    escalate,
    fax,
    forward,
    list,
    note,
    outbox,
    page,
    pager,
    plan,
    post,
    publish,
    published,
    resend,
    seal,
  });
};

const permits: ReadonlyMap<string, BasePermit> = new Map([
  [
    'broadcaster',
    { actors: [], id: 'broadcaster', scopes: [SCOPE, 'message:broadcast'] },
  ],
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
