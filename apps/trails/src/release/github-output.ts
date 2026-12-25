import { appendFile } from 'node:fs/promises';

/**
 * Add step outputs to the file GitHub Actions names in `GITHUB_OUTPUT`.
 *
 * A step shares one output file across all its commands, so the values are
 * appended. Replacing the file would drop outputs the step wrote earlier.
 */
export const appendGitHubOutput = async (
  outputPath: string | undefined,
  values: Record<string, boolean | number | string | undefined>
): Promise<void> => {
  if (!outputPath) {
    return;
  }
  const lines = Object.entries(values).map(
    ([key, value]) => `${key}=${value ?? ''}`
  );
  await appendFile(outputPath, `${lines.join('\n')}\n`);
};
