/**
 * Git arguments that list every path a revision range touches.
 *
 * Deleted files stay in the list, a moved file counts at its old and its new
 * path, and NUL separation keeps Git from quoting non-ASCII names.
 */
export const changedFilesDiffCommand = (range: string): readonly string[] => [
  'git',
  'diff',
  '--name-only',
  '--no-renames',
  '-z',
  range,
];

/** Split the NUL-separated path list that `git ... -z` prints. */
export const parseNulSeparatedPaths = (output: string): readonly string[] =>
  output.split('\0').filter((path) => path.length > 0);
