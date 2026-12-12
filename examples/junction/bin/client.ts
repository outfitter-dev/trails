#!/usr/bin/env bun

import { runTypedClientDemo } from '../src/client.js';

const token = process.env['JUNCTION_TOKEN'];
if (token === undefined || token.length === 0) {
  process.stderr.write('JUNCTION_TOKEN is required\n');
  process.exitCode = 1;
} else {
  const result = await runTypedClientDemo({
    baseUrl: process.env['JUNCTION_URL'] ?? 'http://127.0.0.1:3000/api',
    token,
  });

  if (result.isErr()) {
    process.stderr.write(
      `${result.error.name} (${result.error.category}): ${result.error.message}\n`
    );
    process.exitCode = 1;
  } else {
    process.stdout.write(`${JSON.stringify(result.value, null, 2)}\n`);
  }
}
