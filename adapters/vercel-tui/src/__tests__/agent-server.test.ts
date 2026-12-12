import { expect, test } from 'bun:test';

test('forwards a real tui agentServer to runApp', async () => {
  const child = Bun.spawn(['bun', 'src/__tests__/fixtures/agent-server.ts'], {
    cwd: import.meta.dir.replace('/src/__tests__', ''),
    stderr: 'pipe',
    stdout: 'pipe',
  });
  const [exitCode, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);

  expect(stderr).toBe('');
  expect(exitCode).toBe(0);
  expect(stdout).toContain('agent-server-ready');
});
