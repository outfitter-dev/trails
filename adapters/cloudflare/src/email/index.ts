/**
 * Cloudflare Email Service sending for Trails.
 *
 * `cloudflareEmail` authors an ordinary `resource()` definition wrapping one
 * `send_email` binding. A refused message comes back as a `Result` error of the
 * kind that fits Cloudflare's error code. Receiving email is not covered.
 */

import {
  InternalError,
  NetworkError,
  PermissionError,
  RateLimitError,
  Result,
  ValidationError,
  resource,
} from '@ontrails/core';
import type { Resource, TrailsError } from '@ontrails/core';

import { registerEnvBinding } from '../env.js';

/** An address, alone or with the name to show beside it. */
export type CloudflareEmailAddress =
  | string
  | { readonly email: string; readonly name: string };

type EmailRecipients =
  | CloudflareEmailAddress
  // Cloudflare's own type for the binding takes a mutable array.
  | CloudflareEmailAddress[];

/** A file sent with a message. */
export interface CloudflareEmailAttachment {
  /** The file itself, or its content as base64 text. */
  readonly content: string | ArrayBuffer | ArrayBufferView;
  /** The ID an inline image is referred to by in `html`. */
  readonly contentId?: string;
  readonly disposition: 'attachment' | 'inline';
  readonly filename: string;
  /** The file's MIME type, such as `application/pdf`. */
  readonly type: string;
}

/**
 * One message to send. It needs a `text` or `html` body, and at least one
 * address in `to`, `cc` or `bcc`.
 */
export interface CloudflareEmailMessage {
  readonly attachments?: CloudflareEmailAttachment[];
  readonly bcc?: EmailRecipients;
  readonly cc?: EmailRecipients;
  /** An address on a domain that is set up for Email Sending. */
  readonly from: CloudflareEmailAddress;
  readonly headers?: Record<string, string>;
  readonly html?: string;
  readonly replyTo?: CloudflareEmailAddress;
  readonly subject: string;
  readonly text?: string;
  readonly to?: EmailRecipients;
}

/** What Cloudflare answers once it accepts a message. */
export interface CloudflareEmailReceipt {
  readonly messageId: string;
}

/** The client trails consume. */
export interface CloudflareEmailSender {
  /** Hand a message to Cloudflare. Accepted does not mean delivered. */
  send(
    message: CloudflareEmailMessage
  ): Promise<Result<CloudflareEmailReceipt, TrailsError>>;
}

/** An in-memory sender that keeps what it was given. */
export interface MemoryEmailSender extends CloudflareEmailSender {
  /** The messages sent so far, oldest first. */
  readonly sent: readonly CloudflareEmailMessage[];
}

/**
 * Create an in-memory {@link CloudflareEmailSender} that accepts every message
 * and keeps it in `sent`.
 *
 * @example
 * ```ts
 * import { createMemoryEmailSender } from '@ontrails/cloudflare/email';
 *
 * const mail = createMemoryEmailSender();
 * await mail.send({
 *   from: 'trips@example.com',
 *   subject: 'Trip booked',
 *   text: 'See you at the trailhead.',
 *   to: 'ada@example.com',
 * });
 * mail.sent.length; // 1
 * ```
 */
export const createMemoryEmailSender = (): MemoryEmailSender => {
  const sent: CloudflareEmailMessage[] = [];
  return {
    send: (message) => {
      sent.push(message);
      return Promise.resolve(Result.ok({ messageId: `memory-${sent.length}` }));
    },
    sent,
  };
};

/** Options for {@link cloudflareEmail}. */
export interface CloudflareEmailOptions {
  /** The only addresses the Worker may send to. Any address when left out. */
  readonly allowedDestinationAddresses?: readonly string[] | undefined;
  /** The only addresses the Worker may send from. */
  readonly allowedSenderAddresses?: readonly string[] | undefined;
  /** The name of the binding on the Worker's `env`. */
  readonly binding: string;
  readonly description?: string | undefined;
  readonly meta?: Readonly<Record<string, unknown>> | undefined;
}

interface EmailBinding {
  send(message: CloudflareEmailMessage): Promise<unknown>;
}

// A deployed binding may be a remote stub that answers to any property name, so
// `send` is the only thing worth checking.
const isEmailBinding = (value: unknown): value is EmailBinding =>
  typeof value === 'object' &&
  value !== null &&
  'send' in value &&
  typeof value.send === 'function';

type EmailErrorConstructor = new (
  message: string,
  options: { cause: Error; context: Record<string, unknown> }
) => TrailsError;

/**
 * The error for each code Cloudflare documents. A code that is not here, such
 * as one about the sender's domain or a failed delivery, becomes an
 * `InternalError`: the caller cannot fix it, and a repeat could send twice.
 *
 * @see https://developers.cloudflare.com/email-service/api/send-emails/workers-api/#error-codes
 */
const errorsByCode = new Map<unknown, EmailErrorConstructor>([
  ['E_CONTENT_TOO_LARGE', ValidationError],
  ['E_DAILY_LIMIT_EXCEEDED', RateLimitError],
  ['E_EMAIL_SENDING_NOT_READY', NetworkError],
  ['E_FIELD_MISSING', ValidationError],
  ['E_HEADERS_TOO_LARGE', ValidationError],
  ['E_HEADERS_TOO_MANY', ValidationError],
  ['E_HEADER_NAME_INVALID', ValidationError],
  ['E_HEADER_NOT_ALLOWED', ValidationError],
  ['E_HEADER_USE_API_FIELD', ValidationError],
  ['E_HEADER_VALUE_INVALID', ValidationError],
  ['E_HEADER_VALUE_TOO_LONG', ValidationError],
  ['E_INTERNAL_SERVER_ERROR', NetworkError],
  ['E_RATE_LIMIT_EXCEEDED', RateLimitError],
  ['E_RECIPIENT_NOT_ALLOWED', PermissionError],
  ['E_RECIPIENT_PLAN_RESTRICTED', PermissionError],
  ['E_RECIPIENT_SUPPRESSED', PermissionError],
  ['E_SENDER_NOT_VERIFIED', PermissionError],
  ['E_TOO_MANY_ATTACHMENTS', ValidationError],
  ['E_TOO_MANY_RECIPIENTS', ValidationError],
  ['E_VALIDATION_ERROR', ValidationError],
]);

const toEmailError = (id: string, error: unknown): TrailsError => {
  const cause = error instanceof Error ? error : new Error(String(error));
  const code = 'code' in cause ? cause.code : undefined;
  // Cloudflare throws a `TypeError` without a code for a malformed message.
  const fallback = cause instanceof TypeError ? ValidationError : InternalError;
  const EmailError = errorsByCode.get(code) ?? fallback;
  return new EmailError(
    `Cloudflare did not accept the message from "${id}"${typeof code === 'string' ? `: ${code}` : ''}`,
    { cause, context: { code, resourceId: id } }
  );
};

const createSender = (
  id: string,
  binding: EmailBinding
): CloudflareEmailSender => ({
  send: async (message) => {
    try {
      const receipt = await binding.send(message);
      return typeof receipt === 'object' &&
        receipt !== null &&
        'messageId' in receipt &&
        typeof receipt.messageId === 'string'
        ? Result.ok({ messageId: receipt.messageId })
        : Result.err(
            new InternalError(
              `Cloudflare answered the message from "${id}" without a message ID, so it may have been sent.`,
              { context: { resourceId: id } }
            )
          );
    } catch (error) {
      return Result.err(toEmailError(id, error));
    }
  },
});

/**
 * Author a Trails resource that sends email through Cloudflare Email Service.
 *
 * A dry run sends nothing. Email Sending is in beta, and the sender's domain
 * has to be set up for it first.
 *
 * @example
 * ```ts
 * import { cloudflareEmail } from '@ontrails/cloudflare/email';
 * import { trail, Result } from '@ontrails/core';
 * import { z } from 'zod';
 *
 * const mail = cloudflareEmail('mail', {
 *   allowedSenderAddresses: ['trips@example.com'],
 *   binding: 'EMAIL',
 * });
 *
 * const confirm = trail('trip.confirm', {
 *   implementation: async ({ to }, ctx) => {
 *     const sent = await mail.from(ctx).send({
 *       from: 'trips@example.com',
 *       subject: 'Trip booked',
 *       text: 'See you at the trailhead.',
 *       to,
 *     });
 *     return sent.isErr() ? sent : Result.ok(sent.value);
 *   },
 *   input: z.object({ to: z.email() }),
 *   intent: 'write',
 *   output: z.object({ messageId: z.string() }),
 *   permit: { scopes: ['trips:write'] },
 *   resources: [mail],
 * });
 * ```
 */
export const cloudflareEmail = (
  id: string,
  options: CloudflareEmailOptions
): Resource<CloudflareEmailSender> => {
  const { allowedDestinationAddresses, allowedSenderAddresses, binding } =
    options;
  const context = { binding, resourceId: id };
  const definition = resource<CloudflareEmailSender>(id, {
    create: () =>
      Result.err(
        new InternalError(
          `Resource "${id}" wraps Cloudflare email binding "${binding}", which only exists on a Workers env. Serve the topo with createWorkersHandler from @ontrails/cloudflare/workers, or rely on the in-memory mock in tests.`,
          { context }
        )
      ),
    description:
      options.description ??
      `Cloudflare Email Service sender bound to "${binding}"`,
    dryRun: () => Result.ok({ instance: createMemoryEmailSender() }),
    meta: {
      ...options.meta,
      'cloudflare.binding': binding,
      'cloudflare.email': {
        ...(allowedDestinationAddresses === undefined
          ? {}
          : { allowedDestinationAddresses }),
        ...(allowedSenderAddresses === undefined
          ? {}
          : { allowedSenderAddresses }),
      },
      'cloudflare.service': 'email',
    },
    mock: () => createMemoryEmailSender(),
  });
  registerEnvBinding(definition, {
    binding,
    fromEnv: (value) =>
      isEmailBinding(value)
        ? Result.ok(createSender(id, value))
        : Result.err(
            new InternalError(
              `Worker env binding "${binding}" for resource "${id}" is not an email binding. Check the binding in your Worker configuration.`,
              { context }
            )
          ),
  });
  return definition;
};
