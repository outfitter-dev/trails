/**
 * Minimal semver comparison shared across release tooling.
 *
 * Extracted from `policy.ts` so the release policy engine and the registry
 * classifier compare versions through one implementation instead of two.
 */

interface ParsedSemver {
  readonly build?: string | undefined;
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
  readonly prerelease: string | undefined;
}

// Core numbers and numeric prerelease identifiers forbid leading zeroes;
// alphanumeric prerelease identifiers (e.g. `01a`) and build segments allow them.
const SEMVER_PATTERN =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/u;

export const parseSemver = (version: string): ParsedSemver | undefined => {
  const match = version.match(SEMVER_PATTERN);
  if (!match) {
    return;
  }
  const [, major, minor, patch, prerelease, build] = match;
  if (!major || !minor || !patch) {
    return;
  }
  return {
    ...(build === undefined ? {} : { build }),
    major: Number.parseInt(major, 10),
    minor: Number.parseInt(minor, 10),
    patch: Number.parseInt(patch, 10),
    prerelease,
  };
};

const compareAscii = (left: string, right: string): number => {
  if (left === right) {
    return 0;
  }
  return left < right ? -1 : 1;
};

const compareNumericIdentifiers = (left: bigint, right: bigint): number => {
  if (left === right) {
    return 0;
  }
  return left < right ? -1 : 1;
};

const parsePrerelease = (value: string): (bigint | string)[] =>
  value
    .split('.')
    .map((part) => (/^[0-9]+$/u.test(part) ? BigInt(part) : part));

const comparePrerelease = (leftValue: string, rightValue: string): number => {
  const left = parsePrerelease(leftValue);
  const right = parsePrerelease(rightValue);
  const length = Math.max(left.length, right.length);

  for (let index = 0; index < length; index += 1) {
    const leftPart = left[index];
    const rightPart = right[index];
    if (leftPart === undefined) {
      return -1;
    }
    if (rightPart === undefined) {
      return 1;
    }
    if (leftPart === rightPart) {
      continue;
    }
    if (typeof leftPart === 'bigint' && typeof rightPart === 'bigint') {
      return compareNumericIdentifiers(leftPart, rightPart);
    }
    if (typeof leftPart === 'bigint') {
      return -1;
    }
    if (typeof rightPart === 'bigint') {
      return 1;
    }
    const delta = compareAscii(leftPart, rightPart);
    if (delta !== 0) {
      return delta;
    }
  }

  return 0;
};

/**
 * Compare two semver strings by SemVer 2.0.0 precedence. Returns `-1` when
 * `leftVersion` sorts before `rightVersion`, `1` when it sorts after, and `0`
 * when equal (ignoring build metadata). Unparseable inputs fall back to a
 * locale comparison.
 */
export const compareSemver = (
  leftVersion: string,
  rightVersion: string
): number => {
  const left = parseSemver(leftVersion);
  const right = parseSemver(rightVersion);
  if (!left || !right) {
    return leftVersion.localeCompare(rightVersion);
  }

  for (const key of ['major', 'minor', 'patch'] as const) {
    if (left[key] !== right[key]) {
      return left[key] < right[key] ? -1 : 1;
    }
  }

  if (left.prerelease === right.prerelease) {
    return 0;
  }
  if (!left.prerelease) {
    return 1;
  }
  if (!right.prerelease) {
    return -1;
  }
  return comparePrerelease(left.prerelease, right.prerelease);
};
