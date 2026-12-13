import { expect, test } from 'bun:test';

const timeout = async (): Promise<'timeout'> => {
  await Bun.sleep(3000);
  return 'timeout';
};

test.each([
  ['startup', 0, 'STARTING\nDISPOSED\n'],
  ['mounted', 143, 'USER_SIGNAL\nDISPOSED\n'],
] as const)(
  'SIGTERM drains session resources when %s',
  async (phase, code, expected) => {
    const child = Bun.spawn(
      ['bun', 'src/__tests__/fixtures/signal-resource.ts', phase],
      {
        cwd: import.meta.dir.replace('/src/__tests__', ''),
        stderr: 'pipe',
        stdout: 'pipe',
      }
    );
    const stdout = new Response(child.stdout).text();
    const stderr = new Response(child.stderr).text();
    const outcome = await Promise.race([child.exited, timeout()]);
    if (outcome === 'timeout') {
      child.kill('SIGKILL');
      await child.exited;
      throw new Error('SIGTERM fixture did not exit');
    }

    expect(outcome).toBe(code);
    expect(await stderr).toBe('');
    expect(await stdout).toBe(expected);
  }
);
