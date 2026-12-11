import { describe, expect, test } from 'bun:test';

import { compareSemver, parseSemver } from '../release/semver.js';

describe('release/semver', () => {
  test('matches SemVer 2.0.0 ASCII prerelease precedence against Bun.semver.order', () => {
    expect(compareSemver('1.0.0-a', '1.0.0-B')).toBe(
      Bun.semver.order('1.0.0-a', '1.0.0-B')
    );
    expect(compareSemver('1.0.0-a', '1.0.0-B')).toBe(1);
    expect(compareSemver('1.0.0-B', '1.0.0-a')).toBe(-1);
    expect(compareSemver('1.0.0-alpha.B', '1.0.0-alpha.a')).toBe(-1);
  });

  test('compares numeric prerelease identifiers numerically and below non-numeric identifiers', () => {
    const cases: readonly [string, string, number][] = [
      ['1.0.0-2', '1.0.0-10', -1],
      ['1.0.0-beta.9', '1.0.0-beta.10', -1],
      ['1.0.0-1', '1.0.0-alpha', -1],
      ['1.0.0-alpha.1', '1.0.0-alpha.beta', -1],
      ['1.0.0-alpha', '1.0.0-alpha.1', -1],
      ['1.0.0-9007199254740993', '1.0.0-9007199254740992', 1],
      ['1.0.0-alpha', '1.0.0', -1],
    ];

    for (const [left, right, expected] of cases) {
      expect(compareSemver(left, right)).toBe(expected);
      expect(compareSemver(right, left)).toBe(-expected);
      expect(compareSemver(left, right)).toBe(Bun.semver.order(left, right));
    }
  });

  test('ignores build metadata in version precedence while parsing build segments', () => {
    expect(parseSemver('1.0.0+build.1')).toEqual({
      build: 'build.1',
      major: 1,
      minor: 0,
      patch: 0,
      prerelease: undefined,
    });
    expect(parseSemver('1.0.0-rc.1+sha-abc.2')).toEqual({
      build: 'sha-abc.2',
      major: 1,
      minor: 0,
      patch: 0,
      prerelease: 'rc.1',
    });

    expect(compareSemver('1.0.0+build.1', '1.0.0')).toBe(0);
    expect(compareSemver('1.0.0', '1.0.0+build.1')).toBe(0);
    expect(compareSemver('1.0.0-alpha+1', '1.0.0-alpha+2')).toBe(0);
    expect(compareSemver('1.0.0+build.1', '1.0.0')).toBe(
      Bun.semver.order('1.0.0+build.1', '1.0.0')
    );
  });

  test('preserves localeCompare fallback and strict rejection for unsupported inputs', () => {
    expect(parseSemver('v1.0.0')).toBeUndefined();
    expect(parseSemver('01.0.0')).toBeUndefined();
    expect(parseSemver('1.00.1+ci.1')).toBeUndefined();
    expect(parseSemver('1.0.0-')).toBeUndefined();
    expect(parseSemver('1.0.0-01')).toBeUndefined();
    expect(parseSemver('1.0.0-beta.01')).toBeUndefined();
    expect(parseSemver('1.0.0+')).toBeUndefined();
    expect(parseSemver('1.0.0-alpha..1')).toBeUndefined();
    expect(parseSemver('1.0.0+build..1')).toBeUndefined();
    expect(parseSemver('workspace:*')).toBeUndefined();

    expect(parseSemver('1.0.1+ci.01')).toEqual({
      build: 'ci.01',
      major: 1,
      minor: 0,
      patch: 1,
      prerelease: undefined,
    });
    expect(parseSemver('1.0.0-0.01a')).toEqual({
      major: 1,
      minor: 0,
      patch: 0,
      prerelease: '0.01a',
    });
    expect(compareSemver('1.0.1+ci.01', '1.0.1')).toBe(0);

    expect(compareSemver('workspace:*', '1.0.0')).toBe(
      'workspace:*'.localeCompare('1.0.0')
    );
    expect(compareSemver('1.0.0', 'v1.0.0')).toBe(
      '1.0.0'.localeCompare('v1.0.0')
    );
    expect(compareSemver('1.0.0-alpha..1', '1.0.0-alpha..2')).toBe(
      '1.0.0-alpha..1'.localeCompare('1.0.0-alpha..2')
    );
  });
});
