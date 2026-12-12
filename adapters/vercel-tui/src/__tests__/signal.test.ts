import { expect, test } from 'bun:test';

const timeout = async (): Promise<'timeout'> => {
  await Bun.sleep(3000);
  return 'timeout';
};

test('SIGTERM waits for managed resource disposal before exiting', async () => {
  const child = Bun.spawn(
    ['bun', 'src/__tests__/fixtures/signal-resource.ts'],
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

  expect(outcome).toBe(143);
  expect(await stderr).toBe('');
  expect(await stdout).toContain('USER_SIGNAL\nDISPOSED\n');
});
