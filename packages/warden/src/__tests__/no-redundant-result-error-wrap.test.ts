import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { clearImplementationReturnsResultCache } from '../rules/implementation-returns-result.js';
import { noRedundantResultErrorWrap } from '../rules/no-redundant-result-error-wrap.js';

const TEST_FILE = 'src/trails/entity.ts';

describe('no-redundant-result-error-wrap', () => {
  test('flags Result.err(result.error) for ctx.compose results', () => {
    const code = `
import {
  Result,
  trail
} from '@ontrails/core';

trail('entity.load', {
  composes: ['entity.fetch'],
  implementation: async (input, ctx) => {
    const fetched = await ctx.compose('entity.fetch', input);
    if (fetched.isErr()) {
      return Result.err(fetched.error);
    }
    return Result.ok(fetched.value);
  },
});
`;

    const diagnostics = noRedundantResultErrorWrap.check(code, TEST_FILE);

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]?.rule).toBe('no-redundant-result-error-wrap');
    expect(diagnostics[0]?.severity).toBe('warn');
    expect(diagnostics[0]?.message).toContain('entity.load');
    expect(diagnostics[0]?.message).toContain('Return fetched directly');
  });

  test('flags Result.err(result.error) for Result helper variables', () => {
    const code = `
import {
  Result,
  trail
} from '@ontrails/core';
import type {
  Result as ResultType
} from '@ontrails/core';

const parseInput = (): ResultType<{ readonly id: string }, Error> =>
  Result.err(new Error('bad'));

trail('entity.load', {
  implementation: async (input, ctx) => {
    const parsed = parseInput();
    if (parsed.isErr()) {
      return Result.err(parsed.error);
    }
    return Result.ok(parsed.value);
  },
});
`;

    const diagnostics = noRedundantResultErrorWrap.check(code, TEST_FILE);

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]?.message).toContain('Return parsed directly');
  });

  test('flags re-wrapping conditional Result helper provenance', () => {
    const code = `
import {
  Result,
  trail
} from '@ontrails/core';
import type {
  Result as ResultType
} from '@ontrails/core';

const parseLeft = (): ResultType<object, Error> => Result.err(new Error('left'));
const parseRight = (): ResultType<object, Error> => Result.err(new Error('right'));

trail('entity.load', {
  implementation: async (input, ctx) => {
    const parsed = input.left ? parseLeft() : parseRight();
    return Result.err(parsed.error);
  },
});
`;

    const diagnostics = noRedundantResultErrorWrap.check(code, TEST_FILE);

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]?.message).toContain('Return parsed directly');
  });

  test('flags re-wrapping aliased parenthesized compose provenance', () => {
    const code = `
import {
  Result,
  trail
} from '@ontrails/core';

trail('entity.load', {
  composes: ['entity.fetch'],
  implementation: async (input, ctx) => {
    const composed = (await ctx.compose('entity.fetch', input));
    const fetched = composed;
    return Result.err(fetched.error);
  },
});
`;

    const diagnostics = noRedundantResultErrorWrap.check(code, TEST_FILE);

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]?.message).toContain('Return fetched directly');
  });

  test('allows returning the Result directly', () => {
    const code = `
import {
  Result,
  trail
} from '@ontrails/core';

trail('entity.load', {
  composes: ['entity.fetch'],
  implementation: async (input, ctx) => {
    const fetched = await ctx.compose('entity.fetch', input);
    if (fetched.isErr()) {
      return fetched;
    }
    return Result.ok(fetched.value);
  },
});
`;

    expect(noRedundantResultErrorWrap.check(code, TEST_FILE)).toEqual([]);
  });

  test('does not flag transformed errors', () => {
    const code = `
import {
  InternalError,
  Result,
  trail
} from '@ontrails/core';

trail('entity.load', {
  composes: ['entity.fetch'],
  implementation: async (input, ctx) => {
    const fetched = await ctx.compose('entity.fetch', input);
    if (fetched.isErr()) {
      return Result.err(new InternalError(fetched.error.message));
    }
    return Result.ok(fetched.value);
  },
});
`;

    expect(noRedundantResultErrorWrap.check(code, TEST_FILE)).toEqual([]);
  });

  test('does not flag variables without visible Result provenance', () => {
    const code = `
import {
  Result,
  trail
} from '@ontrails/core';

trail('entity.load', {
  implementation: async (input, ctx) => {
    const response = await fetch(input.url);
    if (!response.ok) {
      return Result.err(response.error);
    }
    return Result.ok(response);
  },
});
`;

    expect(noRedundantResultErrorWrap.check(code, TEST_FILE)).toEqual([]);
  });

  test('clears provenance after reassignment', () => {
    const code = `
import {
  Result,
  trail
} from '@ontrails/core';

trail('entity.load', {
  composes: ['entity.fetch'],
  implementation: async (input, ctx) => {
    let fetched = await ctx.compose('entity.fetch', input);
    fetched = { error: new Error('different') };
    return Result.err(fetched.error);
  },
});
`;

    expect(noRedundantResultErrorWrap.check(code, TEST_FILE)).toEqual([]);
  });

  test('preserves proven provenance across Result reassignments', () => {
    const code = `
import {
  Result,
  trail
} from '@ontrails/core';

trail('entity.load', {
  composes: ['entity.fetch'],
  implementation: async (input, ctx) => {
    let fetched = Result.err(new Error('initial'));
    if (input.refresh) {
      fetched = await ctx.compose('entity.fetch', input);
    }
    return Result.err(fetched.error);
  },
});
`;

    const diagnostics = noRedundantResultErrorWrap.check(code, TEST_FILE);

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]?.message).toContain('Return fetched directly');
  });

  test('tracks provenance from straight-line Result assignments', () => {
    const code = `
import {
  Result,
  trail
} from '@ontrails/core';

trail('entity.load', {
  composes: ['entity.fetch'],
  implementation: async (input, ctx) => {
    let fetched;
    fetched = await ctx.compose('entity.fetch', input);
    return Result.err(fetched.error);
  },
});
`;

    expect(noRedundantResultErrorWrap.check(code, TEST_FILE)).toHaveLength(1);
  });

  test('clears proven provenance after compound assignments', () => {
    const code = `
import {
  Result,
  trail
} from '@ontrails/core';

trail('entity.load', {
  implementation: async (input, ctx) => {
    let fetched = Result.err(new Error('initial'));
    fetched += Result.err(new Error('other'));
    return Result.err(fetched.error);
  },
});
`;

    expect(noRedundantResultErrorWrap.check(code, TEST_FILE)).toEqual([]);
  });

  test('does not promote branch-local assignments to unconditional Result provenance', () => {
    const code = `
import {
  Result,
  trail
} from '@ontrails/core';

trail('entity.load', {
  implementation: async (input, ctx) => {
    let result = { error: new Error('plain') };
    if (input.valid) {
      result = Result.err(new Error('result'));
    }
    return Result.err(result.error);
  },
});
`;

    expect(noRedundantResultErrorWrap.check(code, TEST_FILE)).toEqual([]);
  });

  test('does not promote unbraced branch assignments', () => {
    const code = `
import {
  Result,
  trail
} from '@ontrails/core';

trail('entity.load', {
  implementation: async (input, ctx) => {
    let result = { error: new Error('plain') };
    if (input.valid) result = Result.err(new Error('result'));
    return Result.err(result.error);
  },
});
`;

    expect(noRedundantResultErrorWrap.check(code, TEST_FILE)).toEqual([]);
  });

  test('keeps block-scoped Result provenance from leaking to outer shadows', () => {
    const code = `
import {
  Result,
  trail
} from '@ontrails/core';

trail('entity.load', {
  composes: ['entity.fetch'],
  implementation: async (input, ctx) => {
    const fetched = { error: new Error('plain') };
    if (input.fetch) {
      const fetched = await ctx.compose('entity.fetch', input);
      if (fetched.isErr()) {
        return fetched;
      }
    }
    return Result.err(fetched.error);
  },
});
`;

    expect(noRedundantResultErrorWrap.check(code, TEST_FILE)).toEqual([]);
  });

  test('block-scoped shadows do not erase outer Result provenance', () => {
    const code = `
import {
  Result,
  trail
} from '@ontrails/core';

trail('entity.load', {
  composes: ['entity.fetch'],
  implementation: async (input, ctx) => {
    const fetched = await ctx.compose('entity.fetch', input);
    if (input.local) {
      const fetched = { error: new Error('plain') };
      void fetched;
    }
    if (fetched.isErr()) {
      return Result.err(fetched.error);
    }
    return Result.ok(fetched.value);
  },
});
`;

    const diagnostics = noRedundantResultErrorWrap.check(code, TEST_FILE);

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]?.message).toContain('Return fetched directly');
  });

  test('does not treat a shadowed helper name as Result provenance', () => {
    const code = `
import {
  Result,
  trail
} from '@ontrails/core';
import type {
  Result as ResultType
} from '@ontrails/core';

const parseInput = (): ResultType<{ readonly id: string }, Error> =>
  Result.err(new Error('bad'));

trail('entity.load', {
  implementation: async (input, ctx) => {
    const parseInput = () => ({ error: new Error('plain') });
    const parsed = parseInput();
    return Result.err(parsed.error);
  },
});
`;

    expect(noRedundantResultErrorWrap.check(code, TEST_FILE)).toEqual([]);
  });

  test('tracks scoped Result helper calls as Result provenance', () => {
    const code = `
import {
  Result,
  trail
} from '@ontrails/core';
import type {
  Result as ResultType
} from '@ontrails/core';

trail('entity.load', {
  implementation: async (input, ctx) => {
    const parseInput = (): ResultType<{ readonly id: string }, Error> =>
      Result.err(new Error('bad'));
    const parsed = parseInput();
    return Result.err(parsed.error);
  },
});
`;

    const diagnostics = noRedundantResultErrorWrap.check(code, TEST_FILE);

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]?.message).toContain('Return parsed directly');
  });

  test('ignores return statements inside nested callbacks', () => {
    const code = `
import {
  Result,
  trail
} from '@ontrails/core';

trail('entity.load', {
  composes: ['entity.fetch'],
  implementation: async (input, ctx) => {
    const fetched = await ctx.compose('entity.fetch', input);
    input.items.map(() => {
      return Result.err(fetched.error);
    });
    return fetched;
  },
});
`;

    expect(noRedundantResultErrorWrap.check(code, TEST_FILE)).toEqual([]);
  });

  test('flags Result.err(result.error) in non-implementation Result helpers', () => {
    const code = `
import {
  Result
} from '@ontrails/core';
import type {
  Result as ResultType
} from '@ontrails/core';

const readConfig = (): ResultType<{ readonly id: string }, Error> =>
  Result.err(new Error('bad'));

export const loadConfig = (): ResultType<{ readonly id: string }, Error> => {
  const loaded = readConfig();
  if (loaded.isErr()) {
    return Result.err(loaded.error);
  }
  return Result.ok(loaded.value);
};
`;

    const diagnostics = noRedundantResultErrorWrap.check(code, TEST_FILE);

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]?.message).toContain('Function "loadConfig"');
    expect(diagnostics[0]?.message).toContain('Return loaded directly');
  });

  test('preserves required wrap for helpers returning a Result-containing object or Promise wrapper', () => {
    const code = `
import {
  Result,
  trail
} from '@ontrails/core';

const readTopCarrier = async (): Promise<{ previous: Result<string, Error>; error: Error }> =>
  ({ previous: Result.ok('prev'), error: new Error('top') });

trail('helper', {
  implementation: (input) => {
    const read = (): { previous: Result<string, Error>; error: Error } => input.lookup();
    const station = read();
    return Result.err(station.error);
  },
});

trail('helper.async', {
  implementation: async () => {
    const station = await readTopCarrier();
    return Result.err(station.error);
  },
});
`;

    expect(noRedundantResultErrorWrap.check(code, TEST_FILE)).toEqual([]);
  });

  test('preserves required wrap for helpers returning mixed Result and raw unions', () => {
    const code = `
import {
  Result,
  trail
} from '@ontrails/core';

const readMixedSync = (): Result<string, Error> | { error: Error } =>
  ({ error: new Error('raw') });

const readMixedError = (): Result<string, Error> | Error =>
  new Error('raw');

const readMixedAsync = async (): Promise<Result<string, Error> | { error: Error }> =>
  ({ error: new Error('async raw') });

trail('helper.mixed', {
  implementation: async (input) => {
    const localMixed = (): Result<string, Error> | { error: Error } => input.lookup();
    if (input.mode === 'local') {
      const station = localMixed();
      return Result.err(station.error);
    }
    if (input.mode === 'sync') {
      const station = readMixedSync();
      return Result.err(station.error);
    }
    if (input.mode === 'error') {
      const station = readMixedError();
      return Result.err(station.error);
    }
    const station = await readMixedAsync();
    return Result.err(station.error);
  },
});
`;

    expect(noRedundantResultErrorWrap.check(code, TEST_FILE)).toEqual([]);
  });

  test('still warns on redundant wraps for true Result unions, Promise<Result>, namespace, alias, and inline import helpers', () => {
    const code = `
import * as Core from '@ontrails/core';
import type {
  Result as ResultAlias
} from '@ontrails/core';

const readUnion = (): ResultAlias<string, Error> | Core.Result<number, Error> =>
  Core.Result.err(new Error('union'));

const readAsync = async (): Promise<Core.Result<string, Error>> =>
  Core.Result.err(new Error('async'));

const readTaggedAsync = (): Promise<Core.Result<string, Error>> & { source: string } =>
  Object.assign(Promise.resolve(Core.Result.err(new Error('tagged'))), {
    source: 'cache',
  });

const readInline = (): import('@ontrails/core').Result<string, Error> =>
  Core.Result.err(new Error('inline'));

Core.trail('helper.true-signatures', {
  implementation: async (input) => {
    if (input.mode === 'union') {
      const out = readUnion();
      return Core.Result.err(out.error);
    }
    if (input.mode === 'async') {
      const out = await readAsync();
      return Core.Result.err(out.error);
    }
    if (input.mode === 'tagged') {
      const out = await readTaggedAsync();
      return Core.Result.err(out.error);
    }
    const out = readInline();
    return Core.Result.err(out.error);
  },
});
`;

    const diagnostics = noRedundantResultErrorWrap.check(code, TEST_FILE);

    expect(diagnostics).toHaveLength(4);
    expect(
      diagnostics.every((d) => d.message.includes('Return out directly'))
    ).toBe(true);
  });

  test('warns on Result.err(x.error) once a mixed Result union is narrowed, while keeping unnarrowed branches clean', () => {
    const code = `
import {
  Result,
  trail
} from '@ontrails/core';

const fetchMaybe = async (): Promise<Result<string, Error> | null> =>
  Result.err(new Error('boom'));

const fetchMixedObj = (): Result<string, Error> | { error: Error } =>
  Result.err(new Error('boom'));

const isResult = (value: unknown): value is Result<string, Error> =>
  typeof value === 'object' && value !== null && 'isErr' in value;

trail('wrap.narrowed', {
  implementation: async (input) => {
    if (input.mode === 'null-narrowed') {
      const out = await fetchMaybe();
      if (out !== null && out.isErr()) {
        return Result.err(out.error);
      }
      return Result.ok('ok');
    }
    if (input.mode === 'predicate-narrowed') {
      const out = fetchMixedObj();
      if (isResult(out) && out.isErr()) {
        return Result.err(out.error);
      }
      return Result.ok('ok');
    }
    const out = fetchMixedObj();
    if (out !== null) {
      return Result.err(out.error);
    }
    return Result.ok('ok');
  },
});
`;

    const diagnostics = noRedundantResultErrorWrap.check(code, TEST_FILE);

    expect(diagnostics).toHaveLength(2);
    expect(
      diagnostics.every((d) => d.message.includes('Return out directly'))
    ).toBe(true);
  });

  describe('relative type-barrel Result re-exports (TRL-1643)', () => {
    let barrelDir: string;

    beforeAll(() => {
      barrelDir = mkdtempSync(join(tmpdir(), 'warden-wrap-barrel-'));
    });

    afterAll(() => {
      clearImplementationReturnsResultCache();
      rmSync(barrelDir, { force: true, recursive: true });
    });

    const writeBarrelFile = (name: string, content: string): string => {
      const fullPath = join(barrelDir, name);
      writeFileSync(fullPath, content, 'utf8');
      return fullPath;
    };

    test('warns on redundant wrap for Result imported through a relative type barrel, and ignores custom local Result barrels', () => {
      clearImplementationReturnsResultCache();
      writeBarrelFile(
        'shared-types.ts',
        `export type { Result as SharedResult } from '@ontrails/core';
`
      );
      writeBarrelFile(
        'fake-types.ts',
        `export type Result<T, E> = { error: E; value?: T };
`
      );
      const validFile = writeBarrelFile(
        'barrel-wrap-valid.ts',
        `import * as Core from '@ontrails/core';
import type { SharedResult } from './shared-types.js';

const lookup = (): SharedResult<string, Error> | null =>
  Core.Result.err(new Error('fail'));

Core.trail('wrap.barrel', {
  implementation: () => {
    const annotated: SharedResult<string, Error> = Core.Result.err(new Error('a'));
    if (annotated.isErr()) {
      return Core.Result.err(annotated.error);
    }
    const maybe = lookup();
    if (maybe === null) {
      return Core.Result.ok('empty');
    }
    return Core.Result.err(maybe.error);
  },
});
`
      );
      const fakeFile = writeBarrelFile(
        'barrel-wrap-fake.ts',
        `import * as Core from '@ontrails/core';
import type { Result } from './fake-types.js';

const makeFake = (): Result<string, Error> => ({ error: new Error('fake') });

Core.trail('wrap.fake-barrel', {
  implementation: () => {
    const fake: Result<string, Error> = makeFake();
    return Core.Result.err(fake.error);
  },
});
`
      );

      const validDiagnostics = noRedundantResultErrorWrap.check(
        readFileSync(validFile, 'utf8'),
        validFile
      );
      const fakeDiagnostics = noRedundantResultErrorWrap.check(
        readFileSync(fakeFile, 'utf8'),
        fakeFile
      );

      expect(validDiagnostics).toHaveLength(2);
      expect(fakeDiagnostics).toHaveLength(0);
    });

    test('does not warn when export * is overridden by a local Result shadow or try/catch/mutation invalidates narrowing', () => {
      clearImplementationReturnsResultCache();
      writeBarrelFile(
        'star-shadowed-wrap.ts',
        `export * from '@ontrails/core';
export type Result<T, E> = { error: E; custom: true };
`
      );
      const shadowedFile = writeBarrelFile(
        'barrel-wrap-star-shadowed.ts',
        `import * as Core from '@ontrails/core';
import type { Result } from './star-shadowed-wrap.js';

const makeShadowed = (): Result<string, Error> => ({
  custom: true,
  error: new Error('shadowed'),
});

const maybeFetch = (): Core.Result<string, Error> | null => null;
const mayThrow = () => {};

Core.trail('wrap.star-shadowed', {
  implementation: (input) => {
    if (input.mode === 'shadowed') {
      const s: Result<string, Error> = makeShadowed();
      return Core.Result.err(s.error);
    }
    if (input.mode === 'try-recover') {
      const res = maybeFetch();
      try {
        mayThrow();
        if (res === null) return Core.Result.ok('empty');
      } catch {
        // recovers without exiting; res may still be null
      }
      return Core.Result.err(res.error);
    }
    if (input.mode === 'for-var-of') {
      var res = maybeFetch();
      if (res === null) return Core.Result.ok('empty');
      for (var res of [null]) {
        // overwrites hoisted var res
      }
      return Core.Result.err(res.error);
    }
    if (input.mode === 'var-fn-redecl') {
      var res = maybeFetch();
      if (res === null) return Core.Result.ok('empty');
      var res = () => 'not a result';
      return Core.Result.err(res.error);
    }
    if (input.mode === 'closure-iife') {
      let res = maybeFetch();
      if (res === null) return Core.Result.ok('empty');
      (() => {
        res = null;
      })();
      return Core.Result.err(res.error);
    }
    let res = maybeFetch();
    if (res === null) return Core.Result.ok('empty');
    input.flag && (res = null);
    return Core.Result.err(res.error);
  },
});
`
      );

      const diagnostics = noRedundantResultErrorWrap.check(
        readFileSync(shadowedFile, 'utf8'),
        shadowedFile
      );

      expect(diagnostics).toHaveLength(0);
    });

    test('does not warn when factory parameter shadows module predicate or destructuring overwrites a narrowed alias', () => {
      const code = `
import {
  Result,
  trail
} from '@ontrails/core';

const isResult = (v: unknown): v is Result<string, Error> =>
  typeof v === 'object' && v !== null && 'isOk' in v;
const maybeFetch = (): Result<string, Error> | null => null;

const makeTrail = (isResult: (_v: unknown) => boolean) =>
  trail('wrap.shadowed-factory-predicate', {
    implementation: (input) => {
      const raw: { error: Error } = input.raw;
      if (isResult(raw)) {
        return Result.err(raw.error);
      }
      return Result.ok('ok');
    },
  });
void makeTrail;

trail('wrap.destructured-alias-overwrite', {
  implementation: () => {
    const res = maybeFetch();
    if (res === null) return Result.ok('empty');
    let current: Result<string, Error> | { error: Error } = res;
    ({ current } = { current: { error: new Error('raw') } });
    return Result.err(current.error);
  },
});

const makeEnclosingMutableWrap = () => {
  let shared: Result<string, Error> | { error: Error } = Result.ok('ok');
  const poison = () => {
    shared = { error: new Error('raw') };
  };
  return trail('wrap.enclosing-mutable-not-narrowed', {
    implementation: () => {
      if (isResult(shared)) {
        poison();
        return Result.err(shared.error);
      }
      return Result.ok('ok');
    },
  });
};
void makeEnclosingMutableWrap;
`;

      expect(noRedundantResultErrorWrap.check(code, TEST_FILE)).toEqual([]);
    });
  });
});
