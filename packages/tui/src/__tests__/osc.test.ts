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

const validToken = 'dummy-token-replace-me';

test('OSC 7577 checks the token for both resume and clear before signing', () => {
  for (const token of [
    'a'.repeat(21),
    'b'.repeat(65),
    `${'x'.repeat(21)}+`,
    `${'x'.repeat(22)}\n`,
    `${'x'.repeat(21)}é`,
  ]) {
    const input = { pid: 1, token };
    for (const result of [
      formatOsc7577Resume({ ...input, argv: ['run'] }),
      formatOsc7577Clear(input),
    ]) {
      expect(result).toEqual({
        emitted: false,
        reason: 'invalid_token',
        sequence: null,
      });
    }
  }
  for (const token of [`-_${'1'.repeat(20)}`, 'Z'.repeat(64)]) {
    const input = { pid: 1, token };
    expect(formatOsc7577Resume({ ...input, argv: ['run'] }).reason).toBe(
      'signed'
    );
    expect(formatOsc7577Clear(input).reason).toBe('signed');
  }
  expect(formatOsc7577Resume({ argv: ['run'], pid: 1, token: '' }).reason).toBe(
    'missing_token'
  );
});

test('OSC 7577 signs safe argv without exposing the token', () => {
  const result = formatOsc7577Resume({
    argv: ['dispatch', '--dashboard'],
    cwd: '/tmp',
    pid: 42,
    timeSeconds: 100,
    token: validToken,
  });
  expect(result).toMatchObject({ emitted: true, reason: 'signed' });
  expect(result.sequence).not.toContain(validToken);
  expect(result.sequence).toContain('argv=');
  expect(formatOsc7577Clear({ pid: 42 }).reason).toBe('missing_token');
});

test('OSC 7577 matches the authoritative resume and clear wire examples', () => {
  const token = validToken;
  const resume = formatOsc7577Resume({
    argv: ['nvim', '-S', '/home/user/.local/state/nvim/sessions/8f2c1d.vim'],
    pid: 74_877,
    timeSeconds: 1_795_543_200,
    token,
  });
  expect(resume.sequence).toBe(
    '\u001B]7577;pid=74877:time=1795543200:argv=bnZpbQ==,LVM=,L2hvbWUvdXNlci8ubG9jYWwvc3RhdGUvbnZpbS9zZXNzaW9ucy84ZjJjMWQudmlt:mac=9dbb99bfb856749a87563839d7ce9062818d78cf25909db93f309e0cd3b1909b\u001B\\'
  );
  expect(
    formatOsc7577Clear({
      pid: 74_877,
      timeSeconds: 1_795_543_200,
      token,
    }).sequence
  ).toBe(
    '\u001B]7577;pid=74877:time=1795543200:clear=1:mac=c30603369f98fef581a4098be889175b0c74f0641e49f8b25f4326cb38f97c93\u001B\\'
  );
});

test('OSC 7577 refuses relative executables, cwd, NULs, and unsafe process values', () => {
  expect(
    formatOsc7577Resume({ argv: ['./run'], pid: 1, token: validToken }).reason
  ).toBe('invalid_argv');
  expect(
    formatOsc7577Resume({
      argv: ['run'],
      cwd: 'relative',
      pid: 1,
      token: validToken,
    }).reason
  ).toBe('invalid_cwd');
  expect(
    formatOsc7577Resume({
      argv: ['run', 'bad\0arg'],
      pid: 1,
      token: validToken,
    }).reason
  ).toBe('invalid_argv');
  expect(
    formatOsc7577Resume({ argv: ['run'], pid: Number.NaN, token: validToken })
      .reason
  ).toBe('invalid_process');
});

test('OSC 7577 enforces protocol argument, byte, control, and positive integer limits', () => {
  expect(
    formatOsc7577Resume({
      argv: ['run', ...Array.from({ length: 63 }, () => '')],
      pid: 1,
      timeSeconds: 1,
      token: validToken,
    }).reason
  ).toBe('signed');
  expect(
    formatOsc7577Resume({
      argv: ['run', ...Array.from({ length: 64 }, () => '')],
      pid: 1,
      timeSeconds: 1,
      token: validToken,
    }).reason
  ).toBe('invalid_argv');
  expect(
    formatOsc7577Resume({
      argv: ['run', 'x'.repeat(1458)],
      pid: 1,
      timeSeconds: 1,
      token: validToken,
    }).reason
  ).toBe('signed');
  expect(
    formatOsc7577Resume({
      argv: ['run', 'x'.repeat(1459)],
      pid: 1,
      timeSeconds: 1,
      token: validToken,
    }).reason
  ).toBe('invalid_argv');
  for (const control of ['\n', '\u007F', '\u0085']) {
    expect(
      formatOsc7577Resume({
        argv: ['run', `bad${control}arg`],
        pid: 1,
        timeSeconds: 1,
        token: validToken,
      }).reason
    ).toBe('invalid_argv');
    expect(
      formatOsc7577Resume({
        argv: ['run'],
        cwd: `/tmp/bad${control}path`,
        pid: 1,
        timeSeconds: 1,
        token: validToken,
      }).reason
    ).toBe('invalid_cwd');
  }
  expect(
    formatOsc7577Resume({
      argv: ['run'],
      pid: 0,
      timeSeconds: 1,
      token: validToken,
    }).reason
  ).toBe('invalid_process');
  expect(
    formatOsc7577Clear({ pid: 1, timeSeconds: 0, token: validToken }).reason
  ).toBe('invalid_process');
});
