import { describe, expect, test } from 'bun:test';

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
});
