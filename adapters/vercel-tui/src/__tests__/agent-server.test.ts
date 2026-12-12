import { expect, test } from 'bun:test';

const timeout = async (): Promise<'timeout'> => {
  await Bun.sleep(3000);
  return 'timeout';
};

test('forwards a real tui agentServer to runApp', async () => {
  const child = Bun.spawn(['bun', 'src/__tests__/fixtures/agent-server.ts'], {
    cwd: import.meta.dir.replace('/src/__tests__', ''),
    stderr: 'pipe',
    stdout: 'pipe',
  });
  const stdout = new Response(child.stdout).text();
  const stderr = new Response(child.stderr).text();
  const outcome = await Promise.race([child.exited, timeout()]);
  if (outcome === 'timeout') {
    child.kill('SIGKILL');
    await child.exited;
    throw new Error('process-owned agentServer fixture did not exit');
  }

  expect(await stderr).toBe('');
  expect(outcome).toBe(0);
  expect(await stdout).toContain('agent-server-ready');
});
