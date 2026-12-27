import { describe, expect, test } from 'bun:test';
import {
  InternalError,
  NetworkError,
  PermissionError,
  RateLimitError,
  Result,
  ValidationError,
  executeTrail,
  topo,
  trail,
} from '@ontrails/core';
import { testAll } from '@ontrails/testing';
import { z } from 'zod';

import { buildEnvResourceOverrides } from '../../env.js';
import { cloudflareEmail, createMemoryEmailSender } from '../index.js';
import type {
  CloudflareEmailMessage,
  CloudflareEmailSender,
} from '../index.js';

const mail = cloudflareEmail('mail', { binding: 'EMAIL' });

const confirm = trail('trip.confirm', {
  examples: [
    {
      expected: { messageId: 'memory-1' },
      input: { to: 'ada@example.com' },
      name: 'Confirm',
    },
  ],
  implementation: async ({ to }, ctx) => {
    const sent = await mail.from(ctx).send({
      from: 'trips@example.com',
      subject: 'Trip booked',
      text: 'See you at the trailhead.',
      to,
    });
    return sent.isErr() ? sent : Result.ok(sent.value);
  },
  input: z.object({ to: z.string() }),
  intent: 'write',
  output: z.object({ messageId: z.string() }),
  permit: 'public',
  resources: [mail],
});

const app = topo('email', { confirm, mail });

const message: CloudflareEmailMessage = {
  from: 'trips@example.com',
  subject: 'Trip booked',
  text: 'See you at the trailhead.',
  to: 'ada@example.com',
};

const isSender = (value: unknown): value is CloudflareEmailSender =>
  typeof value === 'object' && value !== null && 'send' in value;

const senderFor = (send: () => Promise<unknown>): CloudflareEmailSender => {
  const overrides = buildEnvResourceOverrides(app, {
    EMAIL: { send },
  }).unwrap();
  const sender = overrides['mail'];
  if (!isSender(sender)) {
    throw new Error('Expected an email sender');
  }
  return sender;
};

const errorFor = async (thrown: Error) => {
  const sent = await senderFor(() => Promise.reject(thrown)).send(message);
  return sent.isErr() ? sent.error : undefined;
};

testAll(app);

describe('cloudflareEmail', () => {
  test('a trail sends through the declared resource', async () => {
    const sender = createMemoryEmailSender();
    const result = await executeTrail(
      confirm,
      { to: 'ada@example.com' },
      { resources: { mail: sender } }
    );

    expect(result.unwrap()).toEqual({ messageId: 'memory-1' });
    expect(sender.sent).toEqual([message]);
  });

  test('a dry run sends nothing', async () => {
    const sender = createMemoryEmailSender();
    const result = await executeTrail(
      confirm,
      { to: 'ada@example.com' },
      { dryRun: true, resources: { mail: sender } }
    );

    expect(result.isOk()).toBe(true);
    expect(sender.sent).toEqual([]);
  });

  test.each([
    ['E_FIELD_MISSING', ValidationError],
    ['E_RECIPIENT_PLAN_RESTRICTED', PermissionError],
    ['E_DAILY_LIMIT_EXCEEDED', RateLimitError],
    ['E_INTERNAL_SERVER_ERROR', NetworkError],
    ['E_SENDER_NOT_VERIFIED', PermissionError],
    ['E_SENDER_DOMAIN_NOT_CONFIGURED', InternalError],
    ['E_SOMETHING_NEW', InternalError],
  ])('reports %s as the error that fits', async (code, EmailError) => {
    const cause = Object.assign(new Error('refused'), { code });
    const error = await errorFor(cause);

    expect(error).toBeInstanceOf(EmailError);
    expect(error?.message).toContain(code);
    expect(error?.cause).toBe(cause);
  });

  test('reports a malformed message as invalid input', async () => {
    expect(await errorFor(new TypeError('bad address'))).toBeInstanceOf(
      ValidationError
    );
  });

  test('does not claim success without a message ID', async () => {
    const sent = await senderFor(() => Promise.resolve({})).send(message);

    expect(sent.isErr() && sent.error.message).toContain('may have been sent');
  });

  test('refuses a binding that cannot send', () => {
    const overrides = buildEnvResourceOverrides(app, { EMAIL: {} });

    expect(overrides.isErr() && overrides.error.message).toContain(
      'is not an email binding'
    );
  });
});
