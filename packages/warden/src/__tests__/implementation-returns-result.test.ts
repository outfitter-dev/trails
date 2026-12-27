import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test';
import * as nodeFs from 'node:fs';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  clearImplementationReturnsResultCache,
  implementationReturnsResult,
} from '../rules/implementation-returns-result.js';

const TEST_FILE = 'test.ts';

const writeReadCountFixture = (
  writeFile: (name: string, content: string) => string
): { readonly implPath: string; readonly caller: string } => {
  const implPath = writeFile(
    'impl-readcount.ts',
    `const helper = async (): Promise<Result<object, Error>> =>
  Result.ok({ ok: true });

export default helper;
`
  );
  writeFile(
    'barrel-readcount.ts',
    `export { default as foo } from './impl-readcount.js';
`
  );
  const caller = writeFile(
    'caller-readcount.ts',
    `import {
  foo
} from './barrel-readcount.js';

trail("entity.report", {
  implementation: async (input, ctx) => {
    return foo();
  }
})`
  );
  return { caller, implPath };
};

describe('implementation-returns-result', () => {
  test('flags raw object return in implementation', () => {
    const code = `
trail("entity.show", {
  implementation: async (input, ctx) => {
    return { name: "foo" };
  }
})`;

    const diagnostics = implementationReturnsResult.check(code, TEST_FILE);

    expect(diagnostics.length).toBe(1);
    expect(diagnostics[0]?.rule).toBe('implementation-returns-result');
    expect(diagnostics[0]?.severity).toBe('error');
    expect(diagnostics[0]?.message).toContain(
      'not a recognized Result expression'
    );
    expect(diagnostics[0]?.message).toContain('await ctx.compose(...)');
    expect(diagnostics[0]?.message).toContain('add a Result return annotation');
  });

  test('allows Result.ok() and returning ctx.compose() results', () => {
    const code = `
trail("entity.onboard", {
  composes: ["entity.create"],
  implementation: async (input, ctx) => {
    const result = await ctx.compose("entity.create", input);
    return result;
  }
})

trail("entity.create", {
  implementation: async (input, ctx) => Result.ok({ id: "123" })
})`;

    const diagnostics = implementationReturnsResult.check(code, TEST_FILE);

    expect(diagnostics.length).toBe(0);
  });

  test('allows conditional returns whose branches are both Result expressions', () => {
    const code = `
trail("entity.show", {
  implementation: (input, ctx) => {
    const note = store.get(input.id);
    return note === undefined
      ? Result.err(new NotFoundError("missing"))
      : Result.ok(note);
  }
})`;

    const diagnostics = implementationReturnsResult.check(code, TEST_FILE);

    expect(diagnostics.length).toBe(0);
  });

  test('allows conditional returns mixing Result literals and Result variables', () => {
    const code = `
trail("entity.pick", {
  implementation: async (input, ctx) => {
    const fallback = await ctx.compose("entity.default", {});
    return input.id === undefined ? fallback : Result.ok({ id: input.id });
  }
})`;

    const diagnostics = implementationReturnsResult.check(code, TEST_FILE);

    expect(diagnostics.length).toBe(0);
  });

  test('allows conditional Result expressions assigned before return', () => {
    const code = `
trail("entity.pick", {
  implementation: async (input, ctx) => {
    const result = input.id === undefined
      ? await ctx.compose("entity.default", {})
      : Result.ok({ id: input.id });
    return result;
  }
})`;

    expect(implementationReturnsResult.check(code, TEST_FILE)).toEqual([]);
  });

  test('allows conditional Result helper calls assigned before return', () => {
    const code = `
const loadDefault = (): Result<object, Error> => Result.ok({ id: "default" });
const loadInput = (): Result<object, Error> => Result.ok({ id: "input" });

trail("entity.pick", {
  implementation: (input, ctx) => {
    const result = input.id === undefined ? loadDefault() : loadInput();
    return result;
  }
})`;

    expect(implementationReturnsResult.check(code, TEST_FILE)).toEqual([]);
  });

  test('allows aliases and parenthesized compose results', () => {
    const code = `
trail("entity.pick", {
  implementation: async (input, ctx) => {
    const composed = (await ctx.compose("entity.default", {}));
    const result = composed;
    return result;
  }
})`;

    expect(implementationReturnsResult.check(code, TEST_FILE)).toEqual([]);
  });

  test('clears Result provenance after raw reassignment', () => {
    const code = `
trail("entity.pick", {
  implementation: async (input, ctx) => {
    let result = Result.ok({ id: input.id });
    result = { id: input.id };
    return result;
  }
})`;

    const diagnostics = implementationReturnsResult.check(code, TEST_FILE);

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]?.message).toContain('entity.pick');
  });

  test('preserves proven Result provenance across Result reassignments', () => {
    const code = `
trail("entity.pick", {
  implementation: async (input, ctx) => {
    let result = Result.ok({ id: input.id });
    if (input.useDefault) {
      result = await ctx.compose("entity.default", {});
    }
    return result;
  }
})`;

    expect(implementationReturnsResult.check(code, TEST_FILE)).toEqual([]);
  });

  test('tracks Result provenance from straight-line assignments', () => {
    const code = `
trail("entity.pick", {
  implementation: async (input, ctx) => {
    let result;
    result = await ctx.compose("entity.default", {});
    return result;
  }
})`;

    expect(implementationReturnsResult.check(code, TEST_FILE)).toEqual([]);
  });

  test('clears Result provenance after compound assignments', () => {
    const code = `
trail("entity.pick", {
  implementation: async (input, ctx) => {
    let result = Result.ok({ id: input.id });
    result += Result.ok({ id: "other" });
    return result;
  }
})`;

    expect(implementationReturnsResult.check(code, TEST_FILE)).toHaveLength(1);
  });

  test('does not promote branch-local assignments to unconditional Result provenance', () => {
    const code = `
trail("entity.pick", {
  implementation: async (input, ctx) => {
    let result = { id: input.id };
    if (input.valid) {
      result = Result.ok({ id: input.id });
    }
    return result;
  }
})`;

    const diagnostics = implementationReturnsResult.check(code, TEST_FILE);

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]?.message).toContain('entity.pick');
  });

  test('does not promote unbraced branch assignments', () => {
    const code = `
trail("entity.pick", {
  implementation: async (input, ctx) => {
    let result = { id: input.id };
    if (input.valid) result = Result.ok({ id: input.id });
    return result;
  }
})`;

    expect(implementationReturnsResult.check(code, TEST_FILE)).toHaveLength(1);
  });

  test('allows awaited conditional returns whose branches produce Results', () => {
    const code = `
trail("entity.pick", {
  implementation: async (input, ctx) => {
    return await (input.id === undefined
      ? ctx.compose("entity.default", {})
      : Result.ok({ id: input.id }));
  }
})`;

    const diagnostics = implementationReturnsResult.check(code, TEST_FILE);

    expect(diagnostics.length).toBe(0);
  });

  test('flags conditional Result variables shadowed by non-Result bindings', () => {
    const code = `
trail("entity.pick", {
  implementation: async (input, ctx) => {
    const fallback = await ctx.compose("entity.default", {});
    if (input.raw) {
      const fallback = { id: "raw" };
      return input.raw ? fallback : Result.ok({ id: input.id });
    }
    return fallback;
  }
})`;

    const diagnostics = implementationReturnsResult.check(code, TEST_FILE);

    expect(diagnostics.length).toBe(1);
    expect(diagnostics[0]?.message).toContain('entity.pick');
  });

  test('allows concise ternary implementation bodies with Result branches', () => {
    const code = `
trail("entity.toggle", {
  implementation: (input, ctx) => input.on ? Result.ok({ on: true }) : Result.err(new ValidationError("off"))
})`;

    const diagnostics = implementationReturnsResult.check(code, TEST_FILE);

    expect(diagnostics.length).toBe(0);
  });

  test('allows awaited concise ternary implementation bodies with Result branches', () => {
    const code = `
trail("entity.toggle", {
  implementation: async (input, ctx) => await (input.on
    ? ctx.compose("entity.default", {})
    : Result.ok({ on: false }))
})`;

    const diagnostics = implementationReturnsResult.check(code, TEST_FILE);

    expect(diagnostics.length).toBe(0);
  });

  test('flags conditional returns when a branch is not a Result expression', () => {
    const code = `
trail("entity.show", {
  implementation: (input, ctx) => {
    return input.raw ? { id: "123" } : Result.ok({ id: "123" });
  }
})`;

    const diagnostics = implementationReturnsResult.check(code, TEST_FILE);

    expect(diagnostics.length).toBe(1);
    expect(diagnostics[0]?.message).toContain('entity.show');
  });

  test('flags concise raw implementation bodies', () => {
    const code = `
trail("entity.create", {
  implementation: async (input, ctx) => ({ id: "123" })
})`;

    const diagnostics = implementationReturnsResult.check(code, TEST_FILE);

    expect(diagnostics.length).toBe(1);
    expect(diagnostics[0]?.message).toContain('entity.create');
  });

  test('ignores return statements inside nested callbacks like .map()', () => {
    const code = `
trail("entity.list", {
  implementation: async (input, ctx) => {
    const items = ["a", "b", "c"];
    const mapped = items.map((item) => {
      return { name: item };
    });
    const filtered = items.filter((item) => {
      return item !== "b";
    });
    return Result.ok(mapped);
  }
})`;

    const diagnostics = implementationReturnsResult.check(code, TEST_FILE);

    expect(diagnostics.length).toBe(0);
  });

  test('ignores return statements inside .then() callbacks', () => {
    const code = `
trail("entity.fetch", {
  implementation: async (input, ctx) => {
    const data = await somePromise.then((res) => {
      return res.json();
    });
    return Result.ok(data);
  }
})`;

    const diagnostics = implementationReturnsResult.check(code, TEST_FILE);

    expect(diagnostics.length).toBe(0);
  });

  test('still flags raw returns at the implementation level', () => {
    const code = `
trail("entity.list", {
  implementation: async (input, ctx) => {
    const items = ["a", "b"].map((item) => {
      return { name: item };
    });
    return items;
  }
})`;

    const diagnostics = implementationReturnsResult.check(code, TEST_FILE);

    expect(diagnostics.length).toBe(1);
    expect(diagnostics[0]?.message).toContain('entity.list');
  });

  describe('imported helpers', () => {
    let tmpDir: string;

    beforeAll(() => {
      tmpDir = mkdtempSync(join(tmpdir(), 'warden-impl-result-'));
    });

    afterAll(() => {
      rmSync(tmpDir, { force: true, recursive: true });
    });

    const writeFile = (name: string, content: string): string => {
      const path = join(tmpDir, name);
      writeFileSync(path, content);
      return path;
    };

    test('allows imported helper with Promise<Result<...>> return annotation', () => {
      writeFile(
        'result-helper.ts',
        `export const buildReport = async (): Promise<Result<object, Error>> =>
  Result.ok({ ok: true });
`
      );
      const caller = writeFile(
        'caller.ts',
        `import {
  buildReport
} from './result-helper.js';

trail("entity.report", {
  implementation: async (input, ctx) => {
    return buildReport();
  }
})`
      );

      const diagnostics = implementationReturnsResult.check(
        readFileSync(caller, 'utf8'),
        caller
      );

      expect(diagnostics.length).toBe(0);
    });

    test('allows imported helper with aliased Result return annotation assigned to a variable', () => {
      writeFile(
        'aliased-result-helper.ts',
        `import type {
  Result as ResultType
} from '@ontrails/core';

export const parseAndValidateBody = (): ResultType<object, Error> =>
  Result.ok({ ok: true });
`
      );
      const caller = writeFile(
        'caller-aliased-result.ts',
        `import {
  parseAndValidateBody
} from './aliased-result-helper.js';

trail("message.transmit", {
  implementation: async (input, ctx) => {
    const validated = parseAndValidateBody();
    if (validated.isErr()) {
      return validated;
    }

    return Result.ok({ ok: true });
  }
})`
      );

      const diagnostics = implementationReturnsResult.check(
        readFileSync(caller, 'utf8'),
        caller
      );

      expect(diagnostics.length).toBe(0);
    });

    test('flags imported helper without Result return annotation', () => {
      writeFile(
        'plain-helper.ts',
        `export const buildReport = async () => ({ ok: true });
`
      );
      const caller = writeFile(
        'caller-plain.ts',
        `import {
  buildReport
} from './plain-helper.js';

trail("entity.report", {
  implementation: async (input, ctx) => {
    return buildReport();
  }
})`
      );

      const diagnostics = implementationReturnsResult.check(
        readFileSync(caller, 'utf8'),
        caller
      );

      expect(diagnostics.length).toBe(1);
    });

    test('flags helper imported from bare specifier (node_modules)', () => {
      const caller = writeFile(
        'caller-bare.ts',
        `import {
  buildReport
} from 'some-package';

trail("entity.report", {
  implementation: async (input, ctx) => {
    return buildReport();
  }
})`
      );

      const diagnostics = implementationReturnsResult.check(
        readFileSync(caller, 'utf8'),
        caller
      );

      expect(diagnostics.length).toBe(1);
    });

    test('flags gracefully when target file is unreadable', () => {
      const caller = writeFile(
        'caller-missing.ts',
        `import {
  buildReport
} from './does-not-exist.js';

trail("entity.report", {
  implementation: async (input, ctx) => {
    return buildReport();
  }
})`
      );

      const diagnostics = implementationReturnsResult.check(
        readFileSync(caller, 'utf8'),
        caller
      );

      expect(diagnostics.length).toBe(1);
    });

    describe('specifier re-exports', () => {
      test('allows specifier re-export with source (export { helper } from ...)', () => {
        writeFile(
          'impl-specifier.ts',
          `export const helper = async (): Promise<Result<object, Error>> =>
  Result.ok({ ok: true });
`
        );
        writeFile(
          'barrel-specifier.ts',
          `export { helper } from './impl-specifier.js';
`
        );
        const caller = writeFile(
          'caller-specifier.ts',
          `import {
  helper
} from './barrel-specifier.js';

trail("entity.report", {
  implementation: async (input, ctx) => {
    return helper();
  }
})`
        );

        const diagnostics = implementationReturnsResult.check(
          readFileSync(caller, 'utf8'),
          caller
        );

        expect(diagnostics.length).toBe(0);
      });

      test('allows aliased specifier re-export (export { helper as aliased })', () => {
        writeFile(
          'impl-aliased.ts',
          `export const helper = async (): Promise<Result<object, Error>> =>
  Result.ok({ ok: true });
`
        );
        writeFile(
          'barrel-aliased.ts',
          `export { helper as aliased } from './impl-aliased.js';
`
        );
        const caller = writeFile(
          'caller-aliased.ts',
          `import {
  aliased
} from './barrel-aliased.js';

trail("entity.report", {
  implementation: async (input, ctx) => {
    return aliased();
  }
})`
        );

        const diagnostics = implementationReturnsResult.check(
          readFileSync(caller, 'utf8'),
          caller
        );

        expect(diagnostics.length).toBe(0);
      });

      test('allows specifier re-export without source (same-file)', () => {
        writeFile(
          'barrel-samefile.ts',
          `const helper = async (): Promise<Result<object, Error>> =>
  Result.ok({ ok: true });

export { helper };
`
        );
        const caller = writeFile(
          'caller-samefile.ts',
          `import {
  helper
} from './barrel-samefile.js';

trail("entity.report", {
  implementation: async (input, ctx) => {
    return helper();
  }
})`
        );

        const diagnostics = implementationReturnsResult.check(
          readFileSync(caller, 'utf8'),
          caller
        );

        expect(diagnostics.length).toBe(0);
      });

      test('allows default re-export (export { default as foo } from ...)', () => {
        writeFile(
          'impl-default.ts',
          `const helper = async (): Promise<Result<object, Error>> =>
  Result.ok({ ok: true });

export default helper;
`
        );
        writeFile(
          'barrel-default.ts',
          `export { default as foo } from './impl-default.js';
`
        );
        const caller = writeFile(
          'caller-default.ts',
          `import {
  foo
} from './barrel-default.js';

trail("entity.report", {
  implementation: async (input, ctx) => {
    return foo();
  }
})`
        );

        const diagnostics = implementationReturnsResult.check(
          readFileSync(caller, 'utf8'),
          caller
        );

        expect(diagnostics.length).toBe(0);
      });

      test('reads the re-export target file only once per check (default specifier)', () => {
        // Regression for PR #204: `export { default as foo } from './impl.js'`
        // previously triggered two reads/parses of impl.js within a single
        // check() call — once via the downstream-names walk and once for the
        // default-specifier AST lookup. The loaded target is now threaded
        // through, so impl.js should be read exactly once.
        const { implPath, caller } = writeReadCountFixture(writeFile);

        clearImplementationReturnsResultCache();
        const readSpy = spyOn(nodeFs, 'readFileSync');

        try {
          const diagnostics = implementationReturnsResult.check(
            readFileSync(caller, 'utf8'),
            caller
          );
          expect(diagnostics.length).toBe(0);
          const implReads = readSpy.mock.calls.filter(
            (call) => call[0] === implPath
          );
          expect(implReads.length).toBe(1);
        } finally {
          readSpy.mockRestore();
        }
      });

      test('caps re-export chains beyond one transitive hop', () => {
        // A -> B -> C: caller imports from A, which re-exports from B,
        // which re-exports from C where the helper is declared. The
        // MAX_RERESOLVE_DEPTH=1 cap should prevent resolving C, so the
        // helper name is NOT recognized through the 2-hop chain.
        writeFile(
          'depth-c.ts',
          `export const deepHelper = async (): Promise<Result<object, Error>> =>
  Result.ok({ ok: true });
`
        );
        writeFile(
          'depth-b.ts',
          `export { deepHelper } from './depth-c.js';
`
        );
        writeFile(
          'depth-a.ts',
          `export { deepHelper } from './depth-b.js';
`
        );
        const caller = writeFile(
          'caller-depth.ts',
          `import {
  deepHelper
} from './depth-a.js';

trail("entity.report", {
  implementation: async (input, ctx) => {
    return deepHelper();
  }
})`
        );

        const diagnostics = implementationReturnsResult.check(
          readFileSync(caller, 'utf8'),
          caller
        );

        // 2-hop re-export chain exceeds MAX_RERESOLVE_DEPTH, so the helper's
        // Result annotation is not discoverable and the return is flagged.
        expect(diagnostics.length).toBe(1);
      });

      test('cache does not bleed cycle-truncated results into direct imports', () => {
        // A -> B -> A cycle. When A is resolved first (e.g. through a caller
        // that imports from A), resolving B is attempted while A is in the
        // visited set, which truncates B's transitive view back to A. A naive
        // per-target cache would then persist an empty set for B and wrongly
        // flag a later direct import from B.
        writeFile(
          'ctx-a.ts',
          `export { helper } from './ctx-b.js';
`
        );
        writeFile(
          'ctx-b.ts',
          `export const helper = async (): Promise<Result<object, Error>> =>
  Result.ok({ ok: true });

export { helper as aliasedFromA } from './ctx-a.js';
`
        );
        const callerA = writeFile(
          'caller-ctx-a.ts',
          `import {
  helper
} from './ctx-a.js';

trail("entity.first", {
  implementation: async (input, ctx) => {
    return helper();
  }
})`
        );
        const callerB = writeFile(
          'caller-ctx-b.ts',
          `import {
  helper
} from './ctx-b.js';

trail("entity.second", {
  implementation: async (input, ctx) => {
    return helper();
  }
})`
        );

        // Resolve A first — this walks A -> B (and B -> A is cycle-guarded).
        implementationReturnsResult.check(
          readFileSync(callerA, 'utf8'),
          callerA
        );

        // Now resolve B directly. B's own inline helper must still be
        // recognized as Result-returning, even though an earlier transitive
        // walk touched B under a non-empty parentVisited.
        const diagnostics = implementationReturnsResult.check(
          readFileSync(callerB, 'utf8'),
          callerB
        );

        expect(diagnostics.length).toBe(0);
      });

      test('allows default-imported Result helper (import foo from ...)', () => {
        writeFile(
          'impl-default-import.ts',
          `const helper = async (): Promise<Result<object, Error>> =>
  Result.ok({ ok: true });

export default helper;
`
        );
        const caller = writeFile(
          'caller-default-import.ts',
          `import buildReport from './impl-default-import.js';

trail("entity.report", {
  implementation: async (input, ctx) => {
    return buildReport();
  }
})`
        );

        const diagnostics = implementationReturnsResult.check(
          readFileSync(caller, 'utf8'),
          caller
        );

        expect(diagnostics.length).toBe(0);
      });
    });

    describe('namespace imports and barrel export *', () => {
      test('allows namespace-imported Result helper (import * as ns)', () => {
        writeFile(
          'impl-namespace.ts',
          `export const helper = async (): Promise<Result<object, Error>> =>
  Result.ok({ ok: true });
`
        );
        const caller = writeFile(
          'caller-namespace.ts',
          `import * as ns from './impl-namespace.js';

trail("entity.report", {
  implementation: async (input, ctx) => {
    return ns.helper();
  }
})`
        );

        const diagnostics = implementationReturnsResult.check(
          readFileSync(caller, 'utf8'),
          caller
        );

        expect(diagnostics.length).toBe(0);
      });

      test('flags namespace-imported non-Result member call', () => {
        writeFile(
          'impl-namespace-mixed.ts',
          `export const helper = async (): Promise<Result<object, Error>> =>
  Result.ok({ ok: true });

export const nonResultFn = async () => ({ ok: true });
`
        );
        const caller = writeFile(
          'caller-namespace-mixed.ts',
          `import * as ns from './impl-namespace-mixed.js';

trail("entity.report", {
  implementation: async (input, ctx) => {
    return ns.nonResultFn();
  }
})`
        );

        const diagnostics = implementationReturnsResult.check(
          readFileSync(caller, 'utf8'),
          caller
        );

        expect(diagnostics.length).toBe(1);
      });

      test('falls back gracefully on unresolvable namespace import target', () => {
        const caller = writeFile(
          'caller-namespace-missing.ts',
          `import * as ns from './missing-namespace.js';

trail("entity.report", {
  implementation: async (input, ctx) => {
    return ns.helper();
  }
})`
        );

        const diagnostics = implementationReturnsResult.check(
          readFileSync(caller, 'utf8'),
          caller
        );

        expect(diagnostics.length).toBe(1);
      });

      describe('shadowing by param/const/let', () => {
        test('flags ns.helper() when implementation parameter shadows the namespace import', () => {
          writeFile(
            'impl-ns-shadow-param.ts',
            `export const helper = async (): Promise<Result<object, Error>> =>
  Result.ok({ ok: true });
`
          );
          const caller = writeFile(
            'caller-ns-shadow-param.ts',
            `import * as ns from './impl-ns-shadow-param.js';

trail("entity.report", {
  implementation: async (ns, ctx) => {
    return ns.helper(ctx);
  }
})`
          );

          const diagnostics = implementationReturnsResult.check(
            readFileSync(caller, 'utf8'),
            caller
          );

          // The implementation parameter \`ns\` shadows the namespace import; \`ns.helper()\`
          // is a call on the parameter, not on the namespace, so the return
          // must be flagged rather than silently treated as a Result helper.
          expect(diagnostics.length).toBe(1);
        });

        test('flags ns.helper() when a local const shadows the namespace import', () => {
          writeFile(
            'impl-ns-shadow-const.ts',
            `export const helper = async (): Promise<Result<object, Error>> =>
  Result.ok({ ok: true });
`
          );
          const caller = writeFile(
            'caller-ns-shadow-const.ts',
            `import * as ns from './impl-ns-shadow-const.js';

trail("entity.report", {
  implementation: async (input, ctx) => {
    const ns = { helper: () => ({ ok: true }) };
    return ns.helper(input);
  }
})`
          );

          const diagnostics = implementationReturnsResult.check(
            readFileSync(caller, 'utf8'),
            caller
          );

          expect(diagnostics.length).toBe(1);
        });

        test('flags ns.helper() when a local let shadows the namespace import', () => {
          writeFile(
            'impl-ns-shadow-let.ts',
            `export const helper = async (): Promise<Result<object, Error>> =>
  Result.ok({ ok: true });
`
          );
          const caller = writeFile(
            'caller-ns-shadow-let.ts',
            `import * as ns from './impl-ns-shadow-let.js';

trail("entity.report", {
  implementation: async (input, ctx) => {
    let ns = input;
    return ns.helper(input);
  }
})`
          );

          const diagnostics = implementationReturnsResult.check(
            readFileSync(caller, 'utf8'),
            caller
          );

          expect(diagnostics.length).toBe(1);
        });
      });

      describe('shadowing in for/catch scopes', () => {
        test('flags ns.helper() when a for-init const shadows the namespace import', () => {
          writeFile(
            'impl-ns-shadow-for-init.ts',
            `export const helper = async (): Promise<Result<object, Error>> =>
  Result.ok({ ok: true });
`
          );
          const caller = writeFile(
            'caller-ns-shadow-for-init.ts',
            `import * as ns from './impl-ns-shadow-for-init.js';

trail("entity.report", {
  implementation: async (input, ctx) => {
    for (const ns = 0; ns < 1; ns++) {
      return ns.helper(input);
    }
    return Result.ok({});
  }
})`
          );

          const diagnostics = implementationReturnsResult.check(
            readFileSync(caller, 'utf8'),
            caller
          );

          expect(diagnostics.length).toBe(1);
        });

        test('flags ns.helper() when a for-of binding shadows the namespace import', () => {
          writeFile(
            'impl-ns-shadow-for-of.ts',
            `export const helper = async (): Promise<Result<object, Error>> =>
  Result.ok({ ok: true });
`
          );
          const caller = writeFile(
            'caller-ns-shadow-for-of.ts',
            `import * as ns from './impl-ns-shadow-for-of.js';

trail("entity.report", {
  implementation: async (input, ctx) => {
    for (const ns of [1, 2, 3]) {
      return ns.helper(input);
    }
    return Result.ok({});
  }
})`
          );

          const diagnostics = implementationReturnsResult.check(
            readFileSync(caller, 'utf8'),
            caller
          );

          expect(diagnostics.length).toBe(1);
        });

        test('flags ns.helper() when a catch param shadows the namespace import', () => {
          writeFile(
            'impl-ns-shadow-catch.ts',
            `export const helper = async (): Promise<Result<object, Error>> =>
  Result.ok({ ok: true });
`
          );
          const caller = writeFile(
            'caller-ns-shadow-catch.ts',
            `import * as ns from './impl-ns-shadow-catch.js';

trail("entity.report", {
  implementation: async (input, ctx) => {
    try {
      return Result.ok({});
    } catch (ns) {
      return ns.helper(input);
    }
  }
})`
          );

          const diagnostics = implementationReturnsResult.check(
            readFileSync(caller, 'utf8'),
            caller
          );

          expect(diagnostics.length).toBe(1);
        });

        test('flags ns.helper() when a catch param destructures the namespace name', () => {
          writeFile(
            'impl-ns-shadow-catch-destructure.ts',
            `export const helper = async (): Promise<Result<object, Error>> =>
  Result.ok({ ok: true });
`
          );
          const caller = writeFile(
            'caller-ns-shadow-catch-destructure.ts',
            `import * as ns from './impl-ns-shadow-catch-destructure.js';

trail("entity.report", {
  implementation: async (input, ctx) => {
    try {
      return Result.ok({});
    } catch ({ ns }) {
      return ns.helper(input);
    }
  }
})`
          );

          const diagnostics = implementationReturnsResult.check(
            readFileSync(caller, 'utf8'),
            caller
          );

          expect(diagnostics.length).toBe(1);
        });
      });

      describe('scope-frame coverage (TRL-347)', () => {
        test('flags ns.helper() when a const ns shadow sits in a function-expression implementation body (FunctionBody frame)', () => {
          // Regression: oxc-parser emits `FunctionBody` for regular
          // `function expression() { ... }` bodies, not `BlockStatement`. Without
          // a FunctionBody scope-frame collector, the `const ns = ...` at the
          // top of this body would not push a frame and the module-level
          // namespace import would leak through.
          writeFile(
            'impl-ns-shadow-fn-expr.ts',
            `export const helper = async (): Promise<Result<object, Error>> =>
  Result.ok({ ok: true });
`
          );
          const caller = writeFile(
            'caller-ns-shadow-fn-expr.ts',
            `import * as ns from './impl-ns-shadow-fn-expr.js';

trail("entity.report", {
  implementation: async function(input, ctx) {
    const ns = { helper: () => ({ ok: true }) };
    return ns.helper(input);
  }
})`
          );

          const diagnostics = implementationReturnsResult.check(
            readFileSync(caller, 'utf8'),
            caller
          );

          expect(diagnostics.length).toBe(1);
        });

        test('flags ns.helper() when a hoisted var ns shadows the namespace import', () => {
          // Regression: a `var ns` nested inside a block hoists to the
          // enclosing implementation's function scope. Without function-body-level var
          // hoisting, the namespace import is read as the receiver and the
          // return is silently treated as a Result helper.
          writeFile(
            'impl-ns-shadow-hoisted-var.ts',
            `export const helper = async (): Promise<Result<object, Error>> =>
  Result.ok({ ok: true });
`
          );
          const caller = writeFile(
            'caller-ns-shadow-hoisted-var.ts',
            `import * as ns from './impl-ns-shadow-hoisted-var.js';

trail("entity.report", {
  implementation: async (input, ctx) => {
    if (input) {
      var ns = { helper: () => ({ ok: true }) };
    }
    return ns.helper(input);
  }
})`
          );

          const diagnostics = implementationReturnsResult.check(
            readFileSync(caller, 'utf8'),
            caller
          );

          expect(diagnostics.length).toBe(1);
        });

        test('flags ns.helper() when an unbraced switch case declares a shadowing const', () => {
          // Regression: an unbraced switch case (`case N: const ns = ...;`)
          // does not push a BlockStatement frame. Without the enclosing
          // SwitchStatement collector, the shadow is invisible to the walker.
          writeFile(
            'impl-ns-shadow-switch.ts',
            `export const helper = async (): Promise<Result<object, Error>> =>
  Result.ok({ ok: true });
`
          );
          const caller = writeFile(
            'caller-ns-shadow-switch.ts',
            `import * as ns from './impl-ns-shadow-switch.js';

trail("entity.report", {
  implementation: async (input, ctx) => {
    switch (input.kind) {
      case 'a':
        const ns = { helper: () => ({ ok: true }) };
        return ns.helper(input);
      default:
        return Result.ok({});
    }
  }
})`
          );

          const diagnostics = implementationReturnsResult.check(
            readFileSync(caller, 'utf8'),
            caller
          );

          expect(diagnostics.length).toBe(1);
        });

        test('flags ns.helper() in a sibling switch case when an earlier case declares a shadowing const', () => {
          // Regression: `switch` shares a single lexical scope across every
          // case. A `const ns = ...` in case 'a' shadows the module-level
          // namespace import for every sibling case (including via
          // fall-through). A per-SwitchCase frame would pop the binding when
          // case 'a' ended and miss the shadow in case 'b'.
          writeFile(
            'impl-ns-shadow-switch-fallthrough.ts',
            `export const helper = async (): Promise<Result<object, Error>> =>
  Result.ok({ ok: true });
`
          );
          const caller = writeFile(
            'caller-ns-shadow-switch-fallthrough.ts',
            `import * as ns from './impl-ns-shadow-switch-fallthrough.js';

trail("entity.report", {
  implementation: async (input, ctx) => {
    switch (input.kind) {
      case 'a':
        const ns = { helper: () => ({ ok: true }) };
        return ns.helper(input);
      case 'b':
        return ns.helper(input);
      default:
        return Result.ok({});
    }
  }
})`
          );

          const diagnostics = implementationReturnsResult.check(
            readFileSync(caller, 'utf8'),
            caller
          );

          // Both case 'a' and case 'b' should fire — the const declared in
          // case 'a' is visible across the entire switch scope.
          expect(diagnostics.length).toBe(2);
        });

        test('still resolves ns.helper() correctly when the switch case is braced', () => {
          // Regression: braced cases create a BlockStatement frame nested
          // inside the SwitchStatement frame. The shadow must still apply
          // inside that block, and the sibling case must still see the
          // namespace import (no SwitchStatement-level binding leaks).
          writeFile(
            'impl-ns-shadow-switch-braced.ts',
            `export const helper = async (): Promise<Result<object, Error>> =>
  Result.ok({ ok: true });
`
          );
          const caller = writeFile(
            'caller-ns-shadow-switch-braced.ts',
            `import * as ns from './impl-ns-shadow-switch-braced.js';

trail("entity.report", {
  implementation: async (input, ctx) => {
    switch (input.kind) {
      case 'a': {
        const ns = { helper: () => ({ ok: true }) };
        return ns.helper(input);
      }
      case 'b':
        return ns.helper(input);
      default:
        return Result.ok({});
    }
  }
})`
          );

          const diagnostics = implementationReturnsResult.check(
            readFileSync(caller, 'utf8'),
            caller
          );

          // Only the braced case 'a' should fire — the `const ns` is scoped
          // to the inner block and does not leak into case 'b'.
          expect(diagnostics.length).toBe(1);
        });

        test('flags ns.anything() when the namespace target exports zero Result helpers', () => {
          // Regression: when the target file has no Result-returning exports,
          // `resolveNamespaceSpecifier` used to drop the entry entirely. That
          // made `isNamespaceHelperMemberCall` return false because the
          // namespace binding was absent from the map — the general return-
          // value analysis then fired for the wrong reason. The entry is now
          // recorded with an empty set so the call is correctly identified as
          // a non-Result-helper namespace member call.
          writeFile(
            'impl-ns-empty.ts',
            `export const nonResultFn = async () => ({ ok: true });
`
          );
          const caller = writeFile(
            'caller-ns-empty.ts',
            `import * as ns from './impl-ns-empty.js';

trail("entity.report", {
  implementation: async (input, ctx) => {
    return ns.nonResultFn();
  }
})`
          );

          const diagnostics = implementationReturnsResult.check(
            readFileSync(caller, 'utf8'),
            caller
          );

          expect(diagnostics.length).toBe(1);
        });
      });

      test('allows named import through `export * from` barrel', () => {
        writeFile(
          'impl-star.ts',
          `export const helper = async (): Promise<Result<object, Error>> =>
  Result.ok({ ok: true });
`
        );
        writeFile(
          'barrel-star.ts',
          `export * from './impl-star.js';
`
        );
        const caller = writeFile(
          'caller-star.ts',
          `import {
  helper
} from './barrel-star.js';

trail("entity.report", {
  implementation: async (input, ctx) => {
    return helper();
  }
})`
        );

        const diagnostics = implementationReturnsResult.check(
          readFileSync(caller, 'utf8'),
          caller
        );

        expect(diagnostics.length).toBe(0);
      });

      test('falls back gracefully on `export * from` cycle', () => {
        writeFile(
          'star-cycle-a.ts',
          `export * from './star-cycle-b.js';
`
        );
        writeFile(
          'star-cycle-b.ts',
          `export * from './star-cycle-a.js';
`
        );
        const caller = writeFile(
          'caller-star-cycle.ts',
          `import {
  helper
} from './star-cycle-a.js';

trail("entity.report", {
  implementation: async (input, ctx) => {
    return helper();
  }
})`
        );

        // Should not hang; the helper is not resolvable through the cycle.
        const diagnostics = implementationReturnsResult.check(
          readFileSync(caller, 'utf8'),
          caller
        );

        expect(diagnostics.length).toBe(1);
      });

      test('falls back gracefully on re-export cycle', () => {
        writeFile(
          'cycle-a.ts',
          `export { helper } from './cycle-b.js';
`
        );
        writeFile(
          'cycle-b.ts',
          `export { helper } from './cycle-a.js';
`
        );
        const caller = writeFile(
          'caller-cycle.ts',
          `import {
  helper
} from './cycle-a.js';

trail("entity.report", {
  implementation: async (input, ctx) => {
    return helper();
  }
})`
        );

        // Should not hang. Since the helper's annotation cannot be resolved
        // through the cycle, it falls back to flagging the return as non-Result.
        const diagnostics = implementationReturnsResult.check(
          readFileSync(caller, 'utf8'),
          caller
        );

        expect(diagnostics.length).toBe(1);
      });

      test('flags imported and namespace helpers returning Result-containing objects or mixed unions', () => {
        writeFile(
          'nested-result-carrier.ts',
          `import type {
  Result
} from '@ontrails/core';

export const readCarrier = (): { previous: Result<string, Error>; error: Error } =>
  ({ previous: null as never, error: new Error('fail') });

export const readMixed = (): Result<string, Error> | { error: Error } =>
  ({ error: new Error('fail') });
`
        );
        const caller = writeFile(
          'caller-nested-carrier.ts',
          `import * as helpers from './nested-result-carrier.js';
import {
  readCarrier,
  readMixed
} from './nested-result-carrier.js';

trail("carrier.direct", {
  implementation: async () => readCarrier(),
})

trail("carrier.mixed", {
  implementation: async () => readMixed(),
})

trail("carrier.ns", {
  implementation: async () => helpers.readCarrier(),
})`
        );

        const diagnostics = implementationReturnsResult.check(
          readFileSync(caller, 'utf8'),
          caller
        );

        expect(diagnostics).toHaveLength(3);
      });

      test('allows imported helpers returning namespace-qualified or Result-only union annotations', () => {
        writeFile(
          'true-union-helper.ts',
          `import * as Core from '@ontrails/core';

export const readUnion = (): Core.Result<string, Error> | Core.Result<number, Error> =>
  Core.Result.ok('ok');
`
        );
        const caller = writeFile(
          'caller-true-union.ts',
          `import {
  readUnion
} from './true-union-helper.js';

trail("carrier.union", {
  implementation: async () => readUnion(),
})`
        );

        const diagnostics = implementationReturnsResult.check(
          readFileSync(caller, 'utf8'),
          caller
        );

        expect(diagnostics).toHaveLength(0);
      });
    });
  });

  test('allows returning explicitly Result-typed local helpers', () => {
    const code = `
const buildDetail = (trailId: string): Result<object, Error> =>
  Result.ok({ trailId });

const buildDiff = async (): Promise<Result<object, Error>> =>
  Result.ok({ breaking: [] });

trail("survey", {
  implementation: async (input, ctx) => {
    if (input.diff) {
      return await buildDiff();
    }

    return buildDetail(input.trailId);
  }
})`;

    const diagnostics = implementationReturnsResult.check(code, TEST_FILE);

    expect(diagnostics.length).toBe(0);
  });

  test('allows variables produced by local helpers with aliased Result return annotations', () => {
    const code = `
import type {
  Result as ResultType
} from '@ontrails/core';

const validateReplyTo = (replyTo: string | undefined): ResultType<object, Error> =>
  Result.ok({ replyTo });

trail("message.transmit", {
  implementation: async (input, ctx) => {
    const replyToResult = validateReplyTo(input.replyTo);
    if (replyToResult.isErr()) {
      return replyToResult;
    }

    return Result.ok({ ok: true });
  }
})`;

    const diagnostics = implementationReturnsResult.check(code, TEST_FILE);

    expect(diagnostics.length).toBe(0);
  });

  test('flags guarded pass-through when a helper Result is not inspectable', () => {
    const code = `
const validateExternal = (value: string) => externalValidate(value);

trail("message.transmit", {
  implementation: async (input, ctx) => {
    const validated = validateExternal(input.replyTo);
    if (validated.isErr()) {
      return validated;
    }

    return Result.ok({ ok: true });
  }
})`;

    const diagnostics = implementationReturnsResult.check(code, TEST_FILE);

    expect(diagnostics.length).toBe(1);
    expect(diagnostics[0]?.message).toContain(
      'not a recognized Result expression'
    );
  });

  test('allows guarded pass-through of explicitly annotated helper Results', () => {
    const code = `
const validateExternal = (value: string) => externalValidate(value);

trail("message.transmit", {
  implementation: async (input, ctx) => {
    const validated: Result<object, Error> = validateExternal(input.replyTo);
    if (validated.isErr()) {
      return validated;
    }

    return Result.ok({ ok: true });
  }
})`;

    const diagnostics = implementationReturnsResult.check(code, TEST_FILE);

    expect(diagnostics.length).toBe(0);
  });

  test('flags guarded pass-through of plain objects with isErr methods', () => {
    const code = `
trail("message.transmit", {
  implementation: async () => {
    const maybeResult = {
      isErr: () => true,
      value: { ok: true },
    };
    if (maybeResult.isErr()) {
      return maybeResult;
    }

    return Result.ok({ ok: true });
  }
})`;

    const diagnostics = implementationReturnsResult.check(code, TEST_FILE);

    expect(diagnostics.length).toBe(1);
    expect(diagnostics[0]?.message).toContain(
      'not a recognized Result expression'
    );
  });

  test('flags helper calls when a local binding shadows a Result helper name', () => {
    const code = `
const parseInput = (): Result<object, Error> =>
  Result.ok({ ok: true });

trail("message.transmit", {
  implementation: async (input, ctx) => {
    const parseInput = () => ({ ok: true });
    return parseInput();
  }
})`;

    const diagnostics = implementationReturnsResult.check(code, TEST_FILE);

    expect(diagnostics.length).toBe(1);
    expect(diagnostics[0]?.message).toContain(
      'not a recognized Result expression'
    );
  });

  test('allows helper calls when the local binding has a Result return annotation', () => {
    const code = `
import {
  Result,
  trail
} from '@ontrails/core';

trail("message.transmit", {
  implementation: async () => {
    const finishCreate = async (): Promise<Result<object, Error>> =>
      Result.ok({ ok: true });

    return finishCreate();
  }
})`;

    const diagnostics = implementationReturnsResult.check(code, TEST_FILE);

    expect(diagnostics.length).toBe(0);
  });

  test('flags scoped and module helpers returning Result-containing objects or mixed Result/raw unions', () => {
    const code = `
import {
  Result,
  trail
} from '@ontrails/core';

const readObject = (): { previous: Result<string, Error>; error: Error } =>
  ({ previous: Result.ok('ok'), error: new Error('boom') });

const readAsyncObject = async (): Promise<{ previous: Result<string, Error>; error: Error }> =>
  ({ previous: Result.ok('ok'), error: new Error('boom') });

const readMixedSync = (): Result<string, Error> | Error => new Error('boom');

const readMixedAsync = async (): Promise<Result<string, Error> | null> => null;

trail('helper.object', {
  implementation: (input) => {
    const read = (): { previous: Result<string, Error>; error: Error } => input.lookup();
    const station = read();
    return station;
  },
});

trail('helper.module-object', {
  implementation: () => readObject(),
});

trail('helper.async-object', {
  implementation: async () => await readAsyncObject(),
});

trail('helper.mixed-sync', {
  implementation: () => readMixedSync(),
});

trail('helper.mixed-async', {
  implementation: async () => await readMixedAsync(),
});
`;

    const diagnostics = implementationReturnsResult.check(code, TEST_FILE);

    expect(diagnostics).toHaveLength(5);
  });

  test('rejects shadowed Result or Promise helper return annotations', () => {
    const code = `
import {
  Result as CoreResult,
  trail
} from '@ontrails/core';
import type {
  Promise
} from './fake-promise.js';

type Result<T, E> = { previous: T; error: E };

const fakeSync = (): Result<string, Error> => ({ previous: 'ok', error: new Error('bad') });
const fakeAsync = async (): Promise<CoreResult<string, Error>> =>
  CoreResult.ok('ok') as never;

trail('helper.shadowed-result', {
  implementation: () => fakeSync(),
});

trail('helper.shadowed-promise', {
  implementation: async () => await fakeAsync(),
});
`;

    const diagnostics = implementationReturnsResult.check(code, TEST_FILE);

    expect(diagnostics).toHaveLength(2);
  });

  test('allows true top-level Result helper unions, intersections, namespace refs, and inline imports', () => {
    const code = `
import * as Core from '@ontrails/core';
import type {
  Result as LocalResult
} from '@ontrails/core';

const readUnion = (): LocalResult<string, Error> | Core.Result<number, Error> =>
  Core.Result.ok('ok');

const readAsyncUnion = (): Promise<LocalResult<string, Error>> | Promise<Core.Result<number, Error>> =>
  Promise.resolve(Core.Result.ok(1));

const readIntersected = (): LocalResult<string, Error> & { source?: string } =>
  Core.Result.ok('ok') as LocalResult<string, Error> & { source?: string };

const readTaggedAsync = (): Promise<LocalResult<string, Error>> & { source: string } =>
  Object.assign(Promise.resolve(Core.Result.ok('ok')), { source: 'cache' });

const readInlineImport = (): import('@ontrails/core').Result<string, Error> =>
  Core.Result.ok('ok');

Core.trail('helper.union', {
  implementation: () => readUnion(),
});

Core.trail('helper.async-union', {
  implementation: async () => await readAsyncUnion(),
});

Core.trail('helper.intersected', {
  implementation: () => readIntersected(),
});

Core.trail('helper.tagged-async', {
  implementation: async () => await readTaggedAsync(),
});

Core.trail('helper.inline-import', {
  implementation: () => readInlineImport(),
});
`;

    const diagnostics = implementationReturnsResult.check(code, TEST_FILE);

    expect(diagnostics).toHaveLength(0);
  });

  test('flags tagged Promise returning non-Result carrier object even with object metadata intersection', () => {
    const code = `
import {
  Result,
  trail
} from '@ontrails/core';

const readTaggedCarrier = (): Promise<{ previous: Result<string, Error>; error: Error }> & { source: string } =>
  Object.assign(Promise.resolve({ previous: Result.ok('ok'), error: new Error('fail') }), {
    source: 'cache',
  });

trail('helper.tagged-carrier', {
  implementation: async () => await readTaggedCarrier(),
});
`;

    const diagnostics = implementationReturnsResult.check(code, TEST_FILE);

    expect(diagnostics).toHaveLength(1);
  });

  describe('flow-sensitive narrowing for mixed Result unions (TRL-1643)', () => {
    test('allows mixed Result | null | undefined | primitive unions after proving non-Result branches eliminated', () => {
      const code = `
import {
  Result,
  trail
} from '@ontrails/core';

const maybeFetch = async (): Promise<Result<string, Error> | null> =>
  Result.ok('ok');

const lookupOptional = (): Result<string, Error> | undefined =>
  Result.ok('ok');

const parseOrRaw = (): Result<string, Error> | string =>
  Result.ok('ok');

const findMaybe = (): Result<string, Error> | null | undefined =>
  Result.ok('ok');

trail('narrow.if-not-null', {
  implementation: async () => {
    const res = await maybeFetch();
    if (res !== null) {
      return res;
    }
    return Result.err(new Error('missing'));
  },
});

trail('narrow.early-exit-null', {
  implementation: async () => {
    const res = await maybeFetch();
    if (res === null) {
      return Result.err(new Error('missing'));
    }
    return res;
  },
});

trail('narrow.early-exit-falsy', {
  implementation: () => {
    const res = findMaybe();
    if (!res) {
      return Result.err(new Error('missing'));
    }
    return res;
  },
});

trail('narrow.loose-nullish', {
  implementation: () => {
    const res = findMaybe();
    if (res == null) {
      return Result.err(new Error('missing'));
    }
    return res;
  },
});

trail('narrow.typeof-primitive', {
  implementation: () => {
    const res = parseOrRaw();
    if (typeof res === 'string') {
      return Result.err(new Error(res));
    }
    return res;
  },
});

trail('narrow.typeof-object-and-not-null', {
  implementation: () => {
    const res: Result<string, Error> | string | null = parseOrRaw();
    if (typeof res === 'object' && res !== null) {
      return res;
    }
    return Result.err(new Error('not result'));
  },
});

trail('narrow.ternary', {
  implementation: () => {
    const res = lookupOptional();
    return res !== undefined ? res : Result.err(new Error('missing'));
  },
});
`;

      const diagnostics = implementationReturnsResult.check(code, TEST_FILE);

      expect(diagnostics).toHaveLength(0);
    });

    test('still flags unnarrowed, partially narrowed, non-Result object, and reassigned mixed unions', () => {
      const code = `
import {
  Result,
  trail
} from '@ontrails/core';

const multiMixed = (): Result<string, Error> | string | null =>
  'raw';

const objectMixed = (): Result<string, Error> | { error: Error } =>
  ({ error: new Error('raw') });

const nullableMixed = (): Result<string, Error> | null =>
  null;

trail('narrow.partial-still-flagged', {
  implementation: () => {
    const res = multiMixed();
    if (res !== null) {
      return res;
    }
    return Result.err(new Error('null'));
  },
});

trail('narrow.object-null-check-still-flagged', {
  implementation: () => {
    const res = objectMixed();
    if (res !== null && typeof res === 'object') {
      return res;
    }
    return Result.err(new Error('raw'));
  },
});

trail('narrow.reassigned-invalidates', {
  implementation: () => {
    let res = nullableMixed();
    if (res === null) {
      return Result.err(new Error('missing'));
    }
    res = nullableMixed();
    return res;
  },
});
`;

      const diagnostics = implementationReturnsResult.check(code, TEST_FILE);

      expect(diagnostics).toHaveLength(3);
    });

    test('allows mixed Result | object union narrowed by a proven Result type predicate', () => {
      const code = `
import {
  Result,
  trail
} from '@ontrails/core';

const objectMixed = (): Result<string, Error> | { error: Error } =>
  Result.ok('ok');

const isResult = (value: unknown): value is Result<string, Error> =>
  typeof value === 'object' && value !== null && 'isOk' in value;

trail('narrow.predicate-branch', {
  implementation: () => {
    const res = objectMixed();
    if (isResult(res)) {
      return res;
    }
    return Result.err(res.error);
  },
});

trail('narrow.predicate-early-exit', {
  implementation: () => {
    const res = objectMixed();
    if (!isResult(res)) {
      return Result.err(res.error);
    }
    return res;
  },
});
`;

      const diagnostics = implementationReturnsResult.check(code, TEST_FILE);

      expect(diagnostics).toHaveLength(0);
    });

    test('supports narrowing inside switch cases, exiting if-with-else, and try with exiting catch', () => {
      const code = `
import {
  Result,
  trail
} from '@ontrails/core';

const maybeFetch = (): Result<string, Error> | null => Result.ok('ok');
const log = () => {};

trail('narrow.if-exit-with-else', {
  implementation: () => {
    const res = maybeFetch();
    if (res === null) {
      return Result.err(new Error('missing'));
    } else {
      log();
    }
    return res;
  },
});

trail('narrow.switch-case', {
  implementation: (input) => {
    const res = maybeFetch();
    switch (input.mode) {
      case 'direct': {
        if (res === null) {
          return Result.err(new Error('missing'));
        }
        return res;
      }
      default:
        return Result.ok('fallback');
    }
  },
});

trail('narrow.try-exiting-catch', {
  implementation: () => {
    const res = maybeFetch();
    try {
      if (res === null) {
        return Result.err(new Error('missing'));
      }
    } catch {
      return Result.err(new Error('caught'));
    }
    return res;
  },
});
`;

      const diagnostics = implementationReturnsResult.check(code, TEST_FILE);

      expect(diagnostics).toHaveLength(0);
    });

    test('rejects unsound narrowing across try/catch/finally, switch fall-through, mutation expressions, labeled break, unawaited async, and non-Result guards', () => {
      const code = `
import {
  Result,
  trail
} from '@ontrails/core';

const maybeFetch = (): Result<string, Error> | null => null;
const maybeAsync = async (): Promise<Result<string, Error> | null> => null;
const maybeNumber = (): Result<string, Error> | number => 0;
const maybeString = (): Result<string, Error> | string => '';
const mayThrow = () => {};
const doWork = () => {};
function assertIsResult(value: unknown): asserts value is Result<string, Error> {
  if (!value) throw new Error('nope');
}

trail('unsound.try-catch-recover', {
  implementation: () => {
    const res = maybeFetch();
    try {
      mayThrow();
      if (res === null) return Result.err(new Error('missing'));
    } catch {
      doWork();
    }
    return res;
  },
});

trail('unsound.try-finally', {
  implementation: () => {
    const res = maybeFetch();
    try {
      mayThrow();
      if (res === null) return Result.err(new Error('missing'));
      return res;
    } finally {
      return res;
    }
  },
});

trail('unsound.logical-rhs-mutation', {
  implementation: (input) => {
    let res = maybeFetch();
    if (res === null) return Result.err(new Error('missing'));
    input.flag && (res = null);
    return res;
  },
});

trail('unsound.ternary-branch-mutation', {
  implementation: (input) => {
    let res = maybeFetch();
    if (res === null) return Result.err(new Error('missing'));
    input.flag ? (res = null) : undefined;
    return res;
  },
});

trail('unsound.if-test-mutation', {
  implementation: () => {
    let res = maybeFetch();
    if (res !== null && (res = null) === null) {
      return res;
    }
    return Result.err(new Error('missing'));
  },
});

trail('unsound.destructure-mutation', {
  implementation: () => {
    let res = maybeFetch();
    if (res === null) return Result.err(new Error('missing'));
    ({ res } = { res: null });
    return res;
  },
});

trail('unsound.update-mutation', {
  implementation: () => {
    let res = maybeNumber();
    if (typeof res === 'number') return Result.err(new Error('num'));
    res++;
    return res;
  },
});

trail('unsound.sequence-mutation', {
  implementation: () => {
    let res = maybeFetch();
    if (res === null) return Result.err(new Error('missing'));
    (doWork(), (res = null));
    return res;
  },
});

trail('unsound.hoisted-var-branch', {
  implementation: (input) => {
    var res = maybeFetch();
    if (res === null) return Result.err(new Error('missing'));
    if (input.flag) {
      var res = null;
    }
    return res;
  },
});

trail('unsound.switch-fallthrough-write', {
  implementation: (input) => {
    let res = maybeFetch();
    if (res === null) return Result.err(new Error('missing'));
    switch (input.mode) {
      case 'a':
        res = null;
      case 'b':
        return res;
      default:
        return Result.ok('ok');
    }
  },
});

trail('unsound.labeled-break', {
  implementation: (input) => {
    const res = maybeFetch();
    skip: if (res === null) {
      if (input.keep) break skip;
      return Result.err(new Error('missing'));
    }
    return res;
  },
});

trail('unsound.unawaited-async', {
  implementation: () => {
    const res = maybeAsync();
    if (res !== null) {
      return res;
    }
    return Result.err(new Error('missing'));
  },
});

trail('unsound.truthiness-on-string', {
  implementation: () => {
    const res = maybeString();
    if (!res) return Result.err(new Error('empty'));
    return res;
  },
});

trail('unsound.asserts-predicate', {
  implementation: () => {
    const res = maybeFetch();
    if (assertIsResult(res)) {
      return res;
    }
    return Result.err(new Error('missing'));
  },
});
`;

      const diagnostics = implementationReturnsResult.check(code, TEST_FILE);

      expect(diagnostics).toHaveLength(14);
    });

    test('rejects labeled-block/try breaks, hoisted block/try var redeclarations, destructuring writes, loop init re-narrowing, and computed/optional/logical-assign edge cases', () => {
      const code = `
import {
  Result,
  trail
} from '@ontrails/core';

const maybeFetch = (): Result<string, Error> | null => null;
const mayThrow = () => {};
const tag = (_s: TemplateStringsArray, _v: unknown) => '';

trail('edge.labeled-block-break', {
  implementation: (input) => {
    const res = maybeFetch();
    outer: {
      if (input.flag) break outer;
      if (res === null) return Result.err(new Error('missing'));
    }
    return res;
  },
});

trail('edge.labeled-try-finally-break', {
  implementation: () => {
    const res = maybeFetch();
    outer: try {
      mayThrow();
      if (res === null) return Result.err(new Error('missing'));
    } finally {
      break outer;
    }
    return res;
  },
});

trail('edge.nested-block-var-redecl', {
  implementation: () => {
    var res = maybeFetch();
    if (res === null) return Result.err(new Error('missing'));
    {
      var res = null;
    }
    return res;
  },
});

trail('edge.try-block-var-redecl', {
  implementation: () => {
    var res = maybeFetch();
    if (res === null) return Result.err(new Error('missing'));
    try {
      var res = null;
    } catch {
      return Result.err(new Error('caught'));
    }
    return res;
  },
});

trail('edge.destructure-var-and-default-write', {
  implementation: (input) => {
    var res = maybeFetch();
    if (res === null) return Result.err(new Error('missing'));
    var { res } = { res: null };
    return res;
  },
});

trail('edge.destructure-default-mutation', {
  implementation: (input) => {
    let res = maybeFetch();
    if (res === null) return Result.err(new Error('missing'));
    const { a = (res = null) } = input;
    void a;
    return res;
  },
});

trail('edge.for-init-renarrow-mutated-in-update', {
  implementation: (input) => {
    const ok = maybeFetch();
    if (ok === null) return Result.err(new Error('missing'));
    let res = maybeFetch();
    for (res = ok; input.more(); res = null) {
      if (input.done()) return res;
    }
    return Result.err(new Error('done'));
  },
});

trail('edge.computed-obj-key-mutation', {
  implementation: () => {
    let res = maybeFetch();
    if (res === null) return Result.err(new Error('missing'));
    const obj = { [String((res = null))]: 1 };
    void obj;
    return res;
  },
});

trail('edge.tagged-template-mutation', {
  implementation: () => {
    let res = maybeFetch();
    if (res === null) return Result.err(new Error('missing'));
    tag\`\${(res = null)}\`;
    return res;
  },
});

trail('edge.parenthesized-lhs-mutation', {
  implementation: () => {
    let res = maybeFetch();
    if (res === null) return Result.err(new Error('missing'));
    (res) = null;
    return res;
  },
});

trail('edge.optional-chain-short-circuit-promotion', {
  implementation: (input) => {
    const ok = maybeFetch();
    if (ok === null) return Result.err(new Error('missing'));
    let res = maybeFetch();
    input.obj?.run((res = ok));
    return res;
  },
});

trail('edge.logical-assign-short-circuit-promotion', {
  implementation: (input) => {
    const ok = maybeFetch();
    if (ok === null) return Result.err(new Error('missing'));
    let res = maybeFetch();
    let gate = input.gate;
    gate ??= (res = ok);
    void gate;
    return res;
  },
});
`;

      const diagnostics = implementationReturnsResult.check(code, TEST_FILE);

      expect(diagnostics).toHaveLength(12);
    });

    test('rejects for-var loops, var function redeclarations, loop update state leakage, reassigned predicates, class static blocks, and catch-param defaults', () => {
      const code = `
import {
  Result,
  trail
} from '@ontrails/core';

const maybeFetch = (): Result<string, Error> | null => null;
const mayThrow = () => {};

trail('edge.for-var-of', {
  implementation: () => {
    var res = maybeFetch();
    if (res === null) return Result.err(new Error('missing'));
    for (var res of [null]) {
      // overwrites hoisted var res
    }
    return res;
  },
});

trail('edge.for-var-in', {
  implementation: (input) => {
    var res = maybeFetch();
    if (res === null) return Result.err(new Error('missing'));
    for (var res in input) {
      // overwrites hoisted var res
    }
    return res;
  },
});

trail('edge.var-fn-redecl', {
  implementation: () => {
    var res = maybeFetch();
    if (res === null) return Result.err(new Error('missing'));
    var res = () => 'not a result';
    return res;
  },
});

trail('edge.loop-body-to-update-leak', {
  implementation: (input) => {
    const ok = maybeFetch();
    if (ok === null) return Result.err(new Error('missing'));
    let res = maybeFetch();
    let out = Result.ok('init');
    for (let i = 0; i < 2; i++, out = res) {
      res = ok;
      if (input.flag) res = null;
    }
    return out;
  },
});

trail('edge.reassigned-let-predicate', {
  implementation: (input) => {
    let isRes = (_v: unknown): _v is Result<string, Error> => false;
    isRes = () => true;
    const x: Result<string, Error> | { error: Error } = input.val;
    if (isRes(x)) return x;
    return Result.err(x.error);
  },
});

trail('edge.class-static-block', {
  implementation: () => {
    let res = maybeFetch();
    if (res === null) return Result.err(new Error('missing'));
    class Mutator {
      static {
        res = null;
      }
    }
    void Mutator;
    return res;
  },
});

trail('edge.class-expr-static-block', {
  implementation: () => {
    let res = maybeFetch();
    if (res === null) return Result.err(new Error('missing'));
    const Mutator = class {
      static {
        res = null;
      }
    };
    void Mutator;
    return res;
  },
});

trail('edge.catch-param-default-write', {
  implementation: () => {
    let res = maybeFetch();
    if (res === null) return Result.err(new Error('missing'));
    try {
      mayThrow();
    } catch ({ a = (res = null) }) {
      void a;
      return res;
    }
    return Result.ok('ok');
  },
});
`;

      const diagnostics = implementationReturnsResult.check(code, TEST_FILE);

      expect(diagnostics).toHaveLength(8);
    });

    test('rejects closure-captured mutable mutations (IIFE, callbacks, pre-declared helpers, getters) and module-level mutable predicates, while keeping const bindings narrowed', () => {
      const code = `
import {
  Result,
  trail
} from '@ontrails/core';

const maybeFetch = (): Result<string, Error> | null => null;
let modulePred = (_v: unknown): _v is Result<string, Error> => false;
modulePred = () => true;

trail('closure.iife', {
  implementation: () => {
    let res = maybeFetch();
    if (res === null) return Result.err(new Error('missing'));
    (() => {
      res = null;
    })();
    return res;
  },
});

trail('closure.callback', {
  implementation: () => {
    let res = maybeFetch();
    if (res === null) return Result.err(new Error('missing'));
    [1].forEach(() => {
      res = null;
    });
    return res;
  },
});

trail('closure.predeclared-helper', {
  implementation: () => {
    let res = maybeFetch();
    const reset = () => {
      res = null;
    };
    if (res === null) return Result.err(new Error('missing'));
    reset();
    return res;
  },
});

trail('closure.getter', {
  implementation: () => {
    let res = maybeFetch();
    if (res === null) return Result.err(new Error('missing'));
    const obj = {
      get x() {
        res = null;
        return 1;
      },
    };
    void obj.x;
    return res;
  },
});

trail('closure.module-let-predicate', {
  implementation: (input) => {
    const x: Result<string, Error> | { error: Error } = input.val;
    if (modulePred(x)) return x;
    return Result.err(x.error);
  },
});

trail('closure.const-unaffected-by-inner-shadow', {
  implementation: () => {
    const res = maybeFetch();
    if (res === null) return Result.err(new Error('missing'));
    [1].forEach(() => {
      let res = 1;
      res = 2;
      void res;
    });
    return res;
  },
});
`;

      const diagnostics = implementationReturnsResult.check(code, TEST_FILE);

      expect(diagnostics).toHaveLength(5);
    });

    test('supports hoisted local function predicates, rejects defaulted/shadowed/mutated local predicates, and clears destructured alias provenance', () => {
      const code = `
import {
  Result,
  trail
} from '@ontrails/core';

const maybeObj = (): Result<string, Error> | { error: Error } => Result.ok('ok');
const maybeUndef = (): Result<string, Error> | undefined => undefined;
const isModuleResult = (v: unknown): v is Result<string, Error> =>
  typeof v === 'object' && v !== null && 'isOk' in v;
const isDefaultedResult = (
  v: unknown = Result.ok('fallback')
): v is Result<string, Error> => typeof v === 'object' && v !== null;

trail('hoisted.predicate-ok', {
  implementation: () => {
    const out = maybeObj();
    if (isLocalResult(out)) return out;
    return Result.err(out.error);

    function isLocalResult(v: unknown): v is Result<string, Error> {
      return typeof v === 'object' && v !== null && 'isOk' in v;
    }
  },
});

trail('predicate.default-param-rejected', {
  implementation: () => {
    const out = maybeUndef();
    if (isDefaultedResult(out)) return out;
    return Result.err(new Error('undef'));
  },
});

const makeFactoryTrail = (isModuleResult: (_v: unknown) => boolean) =>
  trail('predicate.enclosing-factory-shadow', {
    implementation: () => {
      const out = maybeObj();
      if (isModuleResult(out)) return out;
      return Result.err(out.error);
    },
  });
void makeFactoryTrail;

trail('predicate.closure-mutated-local-fn', {
  implementation: () => {
    const out = maybeObj();
    const poison = () => {
      isMutated = (() => true) as typeof isMutated;
    };
    poison();
    if (isMutated(out)) return out;
    return Result.err(out.error);

    function isMutated(_v: unknown): _v is Result<string, Error> {
      return false;
    }
  },
});

trail('alias.destructured-overwrite-cleared', {
  implementation: () => {
    const res = maybeUndef();
    if (res === undefined) return Result.err(new Error('missing'));
    let current: Result<string, Error> | { error: Error } = res;
    ({ current } = { current: { error: new Error('raw') } });
    return current;
  },
});

const makeEnclosingMutableTrail = () => {
  let shared: Result<string, Error> | { error: Error } = Result.ok('ok');
  const poison = () => {
    shared = { error: new Error('raw') };
  };
  return trail('enclosing.mutable-not-narrowed', {
    implementation: () => {
      if (isModuleResult(shared)) {
        poison();
        return shared;
      }
      return Result.err(new Error('nope'));
    },
  });
};
void makeEnclosingMutableTrail;
`;

      const diagnostics = implementationReturnsResult.check(code, TEST_FILE);

      expect(diagnostics).toHaveLength(5);
    });
  });

  describe('relative type-barrel Result re-exports (TRL-1643)', () => {
    let barrelDir: string;

    beforeAll(() => {
      barrelDir = mkdtempSync(join(tmpdir(), 'warden-result-barrel-'));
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

    test('recognizes Result re-exported through 1-hop, 2-hop, aliased, star, same-file, and namespace relative type barrels', () => {
      clearImplementationReturnsResultCache();
      writeBarrelFile(
        'core-types.ts',
        `export type { Result, Result as AppResult } from '@ontrails/core';
`
      );
      writeBarrelFile(
        'star-types.ts',
        `export * from '@ontrails/core';
`
      );
      writeBarrelFile(
        'two-hop-types.ts',
        `export type { AppResult as DomainResult } from './core-types.js';
`
      );
      writeBarrelFile(
        'local-reexport-types.ts',
        `import type { Result } from '@ontrails/core';
export type { Result as ReexportedResult };
`
      );
      writeBarrelFile(
        'mixed-helpers.ts',
        `import type { DomainResult } from './two-hop-types.js';
import { Result } from '@ontrails/core';

export const fetchDirect = async (): Promise<DomainResult<string, Error>> =>
  Result.ok('ok');

export const fetchMaybe = async (): Promise<DomainResult<string, Error> | null> =>
  Result.ok('ok');

export const isCoreResult = (value: unknown): value is DomainResult<string, Error> =>
  typeof value === 'object' && value !== null;
`
      );
      const caller = writeBarrelFile(
        'caller-barrel.ts',
        `import { Result, trail } from '@ontrails/core';
import type { Result as DirectBarrelResult, AppResult } from './core-types.js';
import type { Result as StarBarrelResult } from './star-types.js';
import type { DomainResult } from './two-hop-types.js';
import type { ReexportedResult } from './local-reexport-types.js';
import * as Types from './core-types.js';
import { fetchDirect, fetchMaybe, isCoreResult } from './mixed-helpers.js';

const h1 = (): DirectBarrelResult<string, Error> => Result.ok('a');
const h2 = (): AppResult<string, Error> => Result.ok('b');
const h3 = (): StarBarrelResult<string, Error> => Result.ok('c');
const h4 = (): DomainResult<string, Error> => Result.ok('d');
const h5 = (): ReexportedResult<string, Error> => Result.ok('e');
const h6 = (): Types.AppResult<string, Error> => Result.ok('f');
const h7 = (): DomainResult<string, Error> | { error: Error } => Result.ok('g');

trail('barrel.all', {
  implementation: async (input) => {
    if (input.n === 0) return fetchDirect();
    if (input.n === 1) return h1();
    if (input.n === 2) return h2();
    if (input.n === 3) return h3();
    if (input.n === 4) return h4();
    if (input.n === 5) return h5();
    if (input.n === 6) return h6();
    if (input.n === 7) {
      const maybe = await fetchMaybe();
      if (maybe !== null) {
        return maybe;
      }
      return Result.err(new Error('missing'));
    }
    const raw = h7();
    if (isCoreResult(raw)) {
      return raw;
    }
    return Result.err(raw.error);
  },
});
`
      );

      const diagnostics = implementationReturnsResult.check(
        readFileSync(caller, 'utf8'),
        caller
      );

      expect(diagnostics).toHaveLength(0);
    });

    test('rejects local custom Result types exported from relative modules and handles barrel cycles safely', () => {
      clearImplementationReturnsResultCache();
      writeBarrelFile(
        'fake-types.ts',
        `export type Result<T, E> = { ok: T; error: E };
`
      );
      writeBarrelFile(
        'cycle-a.ts',
        `export type { Result } from './cycle-b.js';
`
      );
      writeBarrelFile(
        'cycle-b.ts',
        `export type { Result } from './cycle-a.js';
`
      );
      const caller = writeBarrelFile(
        'caller-fake-and-cycle.ts',
        `import { trail } from '@ontrails/core';
import type { Result } from './fake-types.js';
import type { Result as CyclicResult } from './cycle-a.js';

const fakeHelper = (): Result<string, Error> => ({ ok: 'bad', error: new Error('x') });
const cyclicHelper = (): CyclicResult<string, Error> => ({ ok: 'bad' }) as never;

trail('barrel.fake', {
  implementation: () => fakeHelper(),
});

trail('barrel.cycle', {
  implementation: () => cyclicHelper(),
});
`
      );

      const diagnostics = implementationReturnsResult.check(
        readFileSync(caller, 'utf8'),
        caller
      );

      expect(diagnostics).toHaveLength(2);
    });

    test('rejects export * barrels overridden by local Result shadows or explicit named overrides, caps 3-hop barrels, and isolates cycle caches', () => {
      clearImplementationReturnsResultCache();
      writeBarrelFile(
        'fake-override-source.ts',
        `export type FakeResult<T, E> = { fake: true; ok?: T; error?: E };
`
      );
      writeBarrelFile(
        'star-shadowed.ts',
        `export * from '@ontrails/core';
export type Result<T, E> = { custom: true; value?: T; error?: E };
`
      );
      writeBarrelFile(
        'star-overridden.ts',
        `export * from '@ontrails/core';
export type { FakeResult as Result } from './fake-override-source.js';
`
      );
      writeBarrelFile(
        'hop-1.ts',
        `export type { Result as Hop1Result } from '@ontrails/core';
`
      );
      writeBarrelFile(
        'hop-2.ts',
        `export type { Hop1Result as Hop2Result } from './hop-1.js';
`
      );
      writeBarrelFile(
        'hop-3.ts',
        `export type { Hop2Result as Hop3Result } from './hop-2.js';
`
      );
      writeBarrelFile(
        'iso-cycle-a.ts',
        `export type { Result } from './iso-cycle-b.js';
`
      );
      writeBarrelFile(
        'iso-cycle-b.ts',
        `export type { Result as CycleLoop } from './iso-cycle-a.js';
export type { Result } from '@ontrails/core';
`
      );
      const badCaller = writeBarrelFile(
        'caller-overrides-and-depth.ts',
        `import { Result as CoreResult, trail } from '@ontrails/core';
import type { Result as ShadowedResult } from './star-shadowed.js';
import type { Result as OverriddenResult } from './star-overridden.js';
import type { Hop3Result } from './hop-3.js';

const f1 = (): ShadowedResult<string, Error> => ({ custom: true });
const f2 = (): OverriddenResult<string, Error> => ({ fake: true });
const f3 = (): Hop3Result<string, Error> => CoreResult.ok('too-deep');

trail('barrel.star-shadowed', { implementation: () => f1() });
trail('barrel.star-overridden', { implementation: () => f2() });
trail('barrel.three-hop-capped', { implementation: () => f3() });
`
      );
      const cycleCallerA = writeBarrelFile(
        'caller-iso-a.ts',
        `import { Result as CoreResult, trail } from '@ontrails/core';
import type { Result as AResult } from './iso-cycle-a.js';
const fA = (): AResult<string, Error> => CoreResult.ok('a');
trail('barrel.iso-a', { implementation: () => fA() });
`
      );
      const cycleCallerB = writeBarrelFile(
        'caller-iso-b.ts',
        `import { Result as CoreResult, trail } from '@ontrails/core';
import type { Result as BResult } from './iso-cycle-b.js';
const fB = (): BResult<string, Error> => CoreResult.ok('b');
trail('barrel.iso-b', { implementation: () => fB() });
`
      );

      expect(
        implementationReturnsResult.check(
          readFileSync(badCaller, 'utf8'),
          badCaller
        )
      ).toHaveLength(3);
      expect(
        implementationReturnsResult.check(
          readFileSync(cycleCallerA, 'utf8'),
          cycleCallerA
        )
      ).toHaveLength(0);
      expect(
        implementationReturnsResult.check(
          readFileSync(cycleCallerB, 'utf8'),
          cycleCallerB
        )
      ).toHaveLength(0);
    });

    test('does not let export * leak overridden mixed helpers or predicates from downstream modules', () => {
      clearImplementationReturnsResultCache();
      writeBarrelFile(
        'narrow-inner.ts',
        `import { Result } from '@ontrails/core';
export const fetchMaybe = (): Result<string, Error> | null => Result.ok('ok');
export const isResult = (v: unknown): v is Result<string, Error> =>
  typeof v === 'object' && v !== null;
`
      );
      writeBarrelFile(
        'narrow-override-barrel.ts',
        `export * from './narrow-inner.js';
export const fetchMaybe = (): string | null => 'not-a-result';
export const isResult = (_v: unknown): boolean => true;
`
      );
      const caller = writeBarrelFile(
        'caller-narrow-override.ts',
        `import { Result, trail } from '@ontrails/core';
import { fetchMaybe, isResult } from './narrow-override-barrel.js';

trail('barrel.override-mixed', {
  implementation: () => {
    const res = fetchMaybe();
    if (res !== null) return res;
    return Result.err(new Error('null'));
  },
});

trail('barrel.override-predicate', {
  implementation: (input) => {
    const res: Result<string, Error> | { error: Error } = input.val;
    if (isResult(res)) return res;
    return Result.err(res.error);
  },
});
`
      );

      expect(
        implementationReturnsResult.check(readFileSync(caller, 'utf8'), caller)
      ).toHaveLength(2);
    });

    test('supports default Result barrel exports and private non-exported Result beside export *, and suppresses raw overrides of star-exported Result helpers', () => {
      clearImplementationReturnsResultCache();
      writeBarrelFile(
        'default-result-barrel.ts',
        `export type { Result as default } from '@ontrails/core';
`
      );
      writeBarrelFile(
        'private-type-star-barrel.ts',
        `type Result<T> = { privateOnly: T };
export type * from '@ontrails/core';
`
      );
      writeBarrelFile(
        'barrel-typed-helpers.ts',
        `import { Result } from '@ontrails/core';
import type DefaultResult from './default-result-barrel.js';
export const load = (): DefaultResult<string, Error> => Result.ok('ok');
`
      );
      writeBarrelFile(
        'raw-override-helpers-barrel.ts',
        `export * from './barrel-typed-helpers.js';
export const load = (): string => 'raw-override';
`
      );
      const validCaller = writeBarrelFile(
        'caller-default-and-private-star.ts',
        `import { Result as CoreResult, trail } from '@ontrails/core';
import type AppResult from './default-result-barrel.js';
import type { Result as PublicStarResult } from './private-type-star-barrel.js';

const hDefault = (): AppResult<string, Error> => CoreResult.ok('a');
const hStar = (): PublicStarResult<string, Error> => CoreResult.ok('b');

trail('barrel.default-export', { implementation: () => hDefault() });
trail('barrel.private-local-does-not-hide-star', { implementation: () => hStar() });
`
      );
      const overrideCaller = writeBarrelFile(
        'caller-raw-override-helper.ts',
        `import { trail } from '@ontrails/core';
import { load } from './raw-override-helpers-barrel.js';

trail('barrel.raw-override', { implementation: () => load() });
`
      );

      expect(
        implementationReturnsResult.check(
          readFileSync(validCaller, 'utf8'),
          validCaller
        )
      ).toHaveLength(0);
      expect(
        implementationReturnsResult.check(
          readFileSync(overrideCaller, 'utf8'),
          overrideCaller
        )
      ).toHaveLength(1);
    });
  });

  describe('results destructured from a batch ctx.compose()', () => {
    const check = (body: string) =>
      implementationReturnsResult.check(
        `trail('trip.plan', { implementation: async (input, ctx) => { ${body} } });`,
        TEST_FILE
      );

    test.each([
      'const [first] = await ctx.compose([[show, input]]); return first;',
      'const [, second] = await ctx.compose([[show, input], [list, input]]); if (second.isErr()) { return second; } return Result.ok({});',
    ])('accepts %s', (body) => {
      expect(check(body)).toEqual([]);
    });

    test.each([
      'const [first] = await loadAll([[show, input]]); return first;',
      'const [...all] = await ctx.compose([[show, input]]); return all;',
      'const [{ value }] = await ctx.compose([[show, input]]); return value;',
      'let [first] = await ctx.compose([[show, input]]); first = input; return first;',
    ])('still reports %s', (body) => {
      expect(check(body)).toHaveLength(1);
    });
  });
});
