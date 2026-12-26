const commandText = (cmd: readonly string[]): string => cmd.join(' ');

/** Run a command and return its output. Throws with both streams on failure. */
export const runCapture = async (
  cmd: readonly string[],
  cwd: string,
  env: Readonly<Record<string, string>> = {}
): Promise<string> => {
  const proc = Bun.spawn(cmd as string[], {
    cwd,
    env: { ...process.env, ...env },
    stderr: 'pipe',
    stdin: 'ignore',
    stdout: 'pipe',
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (exitCode !== 0) {
    throw new Error(
      [
        `Command failed in ${cwd}: ${commandText(cmd)}`,
        `exit: ${exitCode}`,
        stdout.trim() ? `stdout:\n${stdout}` : undefined,
        stderr.trim() ? `stderr:\n${stderr}` : undefined,
      ]
        .filter((line): line is string => typeof line === 'string')
        .join('\n')
    );
  }
  return stdout || stderr;
};
