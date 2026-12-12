import { expect, test } from 'bun:test';

import {
  formatOsc7501,
  formatOsc7577Clear,
  formatOsc7577Resume,
} from '../osc.js';

test('OSC 7501 sanitizes identifiers and base64-encodes bounded text', () => {
  const sequence = formatOsc7501({
    id: 'child/evil\u001B]9',
    message: 'hello\u001B]7577;clear=1',
    state: 'working',
  });
  expect(sequence).toContain('id=child/evil-9');
  expect(sequence).not.toContain('hello');
  expect(sequence.split(String.fromCodePoint(27))).toHaveLength(3);
});

test('OSC 7577 signs safe argv without exposing the token', () => {
  const result = formatOsc7577Resume({
    argv: ['dispatch', '--dashboard'],
    cwd: '/tmp',
    pid: 42,
    timeSeconds: 100,
    token: 'secret-token',
  });
  expect(result).toMatchObject({ emitted: true, reason: 'signed' });
  expect(result.sequence).not.toContain('secret-token');
  expect(result.sequence).toContain('argv=');
  expect(formatOsc7577Clear({ pid: 42 }).reason).toBe('missing_token');
});

test('OSC 7577 refuses relative executables, cwd, NULs, and unsafe process values', () => {
  expect(
    formatOsc7577Resume({ argv: ['./run'], pid: 1, token: 'token' }).reason
  ).toBe('invalid_argv');
  expect(
    formatOsc7577Resume({
      argv: ['run'],
      cwd: 'relative',
      pid: 1,
      token: 'token',
    }).reason
  ).toBe('invalid_cwd');
  expect(
    formatOsc7577Resume({ argv: ['run', 'bad\0arg'], pid: 1, token: 'token' })
      .reason
  ).toBe('invalid_argv');
  expect(
    formatOsc7577Resume({ argv: ['run'], pid: Number.NaN, token: 'token' })
      .reason
  ).toBe('invalid_process');
});
