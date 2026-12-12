#!/usr/bin/env bun

import { defaultOnResult } from '@ontrails/cli';
import { fetchTransport } from '@ontrails/client';
import { deriveRemoteCliCommands } from '@ontrails/client/cli';
import { toCommander } from '@ontrails/commander';

import { contract } from '../src/generated/client.js';

// Keep commands that disclose a new endpoint secret out of this example.
const commands = deriveRemoteCliCommands({
  contract,
  include: ['event.list', 'event.replay', 'delivery.list'],
  onResult: defaultOnResult,
  transport: fetchTransport({
    baseUrl: process.env['JUNCTION_URL'] ?? 'http://127.0.0.1:3000/api',
    credential: () => process.env['JUNCTION_TOKEN'],
  }),
}).unwrap();

// oxlint-disable-next-line require-hook -- CLI entry point, not a test file
await toCommander(commands, { name: 'junction-remote' }).parseAsync(
  process.argv
);
