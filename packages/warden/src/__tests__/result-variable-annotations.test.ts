import { expect, test } from 'bun:test';

import { implementationReturnsResult } from '../rules/implementation-returns-result.js';
import { noRedundantResultErrorWrap } from '../rules/no-redundant-result-error-wrap.js';

const check = (body: string) => {
  const source = `import { Result, trail } from '@ontrails/core';
import * as Core from '@ontrails/core';
${body}`;
  const path = '/fixture/annotations.ts';
  return {
    returns: implementationReturnsResult.check(source, path),
    wraps: noRedundantResultErrorWrap.check(source, path),
  };
};

const outside = `trail('outside', { implementation: (input) => {
 const station: Result<string, Error> = input.lookup();
 return station;
}});`;

test('a named class expression shadows its type name only inside the class', () => {
  const body = `const Payload = class Result<T> {
 error!: Error;
 define() {
  trail('inside', { implementation: (input) => {
   const payload: Result<string> | Result<number> = input.lookup();
   return payload;
  }});
 }
};
${outside}`;
  expect(check(body).returns).toHaveLength(1);
  const wrapped = check(
    body
      .replace('return payload;', 'return Core.Result.err(payload.error);')
      .replace('return station;', 'return Result.err(station.error);')
  );
  expect(wrapped.wraps).toHaveLength(1);
  expect(wrapped.wraps[0]?.message).toContain('Trail "outside"');
});

test('unbraced switch cases share a type shadow that ends at the switch', () => {
  const body = `trail('cases', { implementation: (input) => {
 switch (input.kind) {
  case 'first': type Result<T> = { error: Error }; break;
  case 'second': {
   const raw: Result<string> = input.lookup();
   return raw;
  }
 }
 const station: Result<string, Error> = input.lookup();
 return station;
}});`;
  expect(check(body).returns).toHaveLength(1);
  const wrapped = check(
    body
      .replace('return raw;', 'return Core.Result.err(raw.error);')
      .replace('return station;', 'return Result.err(station.error);')
  );
  expect(wrapped.wraps).toHaveLength(1);
  expect(wrapped.wraps[0]?.message).toContain('station.error');
});

test('case type declarations do not shadow the switch discriminant', () => {
  const body = `trail('discriminant', { implementation: (input) => {
 switch ((() => {
  const result: Result<string, Error> = input.lookup();
  return Result.err(result.error);
 })()) {
  case 'first': type Result<T> = { error: Error }; break;
 }
 return Result.ok(null);
}});`;
  expect(check(body).wraps).toHaveLength(1);
});

test.each([
  ['function body', 'const define = function () {', '};'],
  ['static block', 'class Holder { static {', '} }'],
])('type declarations stay inside a %s', (_label, prefix, suffix) => {
  const body = `${prefix}
 type Result<T> = { error: Error };
 trail('inside', { implementation: (input) => {
  const raw: Result<string> = input.lookup();
  return raw;
 }});
${suffix}
${outside}`;
  expect(check(body).returns).toHaveLength(1);
  const wrapped = check(
    body
      .replace('return raw;', 'return Core.Result.err(raw.error);')
      .replace('return station;', 'return Result.err(station.error);')
  );
  expect(wrapped.wraps).toHaveLength(1);
  expect(wrapped.wraps[0]?.message).toContain('Trail "outside"');
});

test.each([
  'Result<string, Error> & ({ source?: string } & { cached?: boolean })',
  '(Result<string, Error> & { source?: string }) & (unknown & { cached?: boolean })',
])('grouped object intersections preserve Result proof: %s', (type) => {
  const body = outside.replace('Result<string, Error>', type);
  expect(check(body).returns).toHaveLength(0);
  expect(
    check(body.replace('return station;', 'return Result.err(station.error);'))
      .wraps
  ).toHaveLength(1);
});

test.each(['any', 'Loose'])(
  'grouping does not admit an unsafe intersection member: %s',
  (type) => {
    const body = `type Loose = any;\n${outside.replace('Result<string, Error>', `Result<string, Error> & ({ source?: string } & ${type})`)}`;
    expect(check(body).returns).toHaveLength(1);
    expect(
      check(
        body.replace('return station;', 'return Result.err(station.error);')
      ).wraps
    ).toHaveLength(0);
  }
);
