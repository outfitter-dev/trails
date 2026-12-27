/** Run a command without the caller's Git location variables, and return its trimmed output. */
export const runCommand = (cmd: readonly string[], cwd: string): string => {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'))
  );
  const result = Bun.spawnSync({
    cmd: [...cmd],
    cwd,
    env,
    stderr: 'pipe',
    stdin: 'ignore',
    stdout: 'pipe',
  });
  if (result.exitCode !== 0) {
    throw new Error(
      `\`${cmd.join(' ')}\` exited ${result.exitCode} in ${cwd}.\n${result.stderr.toString().trim()}`
    );
  }
  return result.stdout.toString().trim();
};
