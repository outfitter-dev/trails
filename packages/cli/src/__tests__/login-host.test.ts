import { afterEach, describe, expect, spyOn, test } from 'bun:test';

import { PermitError } from '@ontrails/core';

import { openLocalBrowser } from '../login-host.js';

const platform = Object.getOwnPropertyDescriptor(process, 'platform');
afterEach(() => {
  if (platform) {
    Object.defineProperty(process, 'platform', platform);
  }
});

describe('native browser launcher', () => {
  test('Windows opens an OAuth URL as one argument without a shell', async () => {
    Object.defineProperty(process, 'platform', { value: 'win32' });
    const url = new URL(
      'https://issuer.example/authorize?state=a%26b&redirect_uri=http%3A%2F%2F127.0.0.1%2Fcallback'
    );
    const spawn = spyOn(Bun, 'spawn').mockReturnValue({
      exited: Promise.resolve(0),
      unref: () => {},
    } as unknown as ReturnType<typeof Bun.spawn>);
    try {
      await openLocalBrowser(url);
      expect(spawn).toHaveBeenCalledWith(
        ['rundll32.exe', 'url.dll,FileProtocolHandler', url.href],
        { stderr: 'ignore', stdout: 'ignore' }
      );
    } finally {
      spawn.mockRestore();
    }
  });

  test('a failed Windows launcher still reports failure', async () => {
    Object.defineProperty(process, 'platform', { value: 'win32' });
    const spawn = spyOn(Bun, 'spawn').mockReturnValue({
      exited: Promise.resolve(1),
      unref: () => {},
    } as unknown as ReturnType<typeof Bun.spawn>);
    try {
      await expect(
        openLocalBrowser(new URL('https://issuer.example/authorize'))
      ).rejects.toBeInstanceOf(PermitError);
    } finally {
      spawn.mockRestore();
    }
  });
});
