#!/usr/bin/env bun

import { fileURLToPath } from 'node:url';

import { bin } from '@ropes/cli/package.json';

// Ropes 0.4.0 can omit a workflow finding or lose a configuration hint.
// Run both even on failure and preserve Knip's diagnostics and exit status.
const run = (cmd: string[]): number => {
  console.error(`$ ${cmd.join(' ')}`);
  const result = Bun.spawnSync({
    cmd,
    stderr: 'inherit',
    stdout: 'inherit',
  });
  return result.exitCode ?? 2;
};

const manifest = import.meta.resolve('@ropes/cli/package.json');
const rope = fileURLToPath(new URL(bin.rope, manifest));
const native = run(['bun', 'run', 'dead-code']);
const preview = run(['bun', rope, 'check', '--strict']);
console.error(
  `Dead-code comparison ended with Knip ${native} and Ropes ${preview}.`
);
process.exitCode = native || preview;
