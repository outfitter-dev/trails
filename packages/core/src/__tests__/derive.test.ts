import { describe, test, expect } from 'bun:test';

import { z } from 'zod';

import {
  AUTH_LOGIN_META_KEY,
  deriveCliPath,
  deriveFields,
  deriveTrailCliCommandRendering,
  normalizeCliCommandPath,
} from '../derive.js';

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('derive', () => {
  describe('cli paths', () => {
    test('top-level trail IDs derive to a one-segment CLI path', () => {
      expect(deriveCliPath('search')).toEqual(['search']);
    });

    test('multi-dot trail IDs derive to the full ordered CLI path', () => {
      expect(deriveCliPath('topo.pin.remove')).toEqual([
        'topo',
        'pin',
        'remove',
      ]);
    });

    test('trail IDs with consecutive dots throw a ValidationError', () => {
      expect(() => deriveCliPath('topo..pin')).toThrow(
        'Trail ID "topo..pin" contains an empty segment'
      );
    });

    test('trail IDs with a leading dot throw a ValidationError', () => {
      expect(() => deriveCliPath('.pin')).toThrow(
        'Trail ID ".pin" contains an empty segment'
      );
    });

    test('trail IDs with a trailing dot throw a ValidationError', () => {
      expect(() => deriveCliPath('pin.')).toThrow(
        'Trail ID "pin." contains an empty segment'
      );
    });
  });

  describe('CLI command route rendering', () => {
    test('normalizes authored canonical command paths', () => {
      expect(normalizeCliCommandPath('wayfind search')).toEqual([
        'wayfind',
        'search',
      ]);
      expect(normalizeCliCommandPath(['wf', 'search'])).toEqual([
        'wf',
        'search',
      ]);
    });

    test('derives canonical and alias routes from trail CLI metadata', () => {
      const rendering = deriveTrailCliCommandRendering({
        cli: {
          aliases: ['find', ['wf', 'search']],
        },
        id: 'wayfind.search',
      });

      expect(rendering.path).toEqual(['wayfind', 'search']);
      expect(rendering.routes).toEqual([
        {
          kind: 'canonical',
          path: ['wayfind', 'search'],
          source: 'derived',
          target: 'wayfind.search',
        },
        {
          kind: 'alias',
          path: ['wayfind', 'find'],
          source: 'trail',
          target: 'wayfind.search',
        },
        {
          kind: 'alias',
          path: ['wf', 'search'],
          source: 'trail',
          target: 'wayfind.search',
        },
      ]);
    });

    test('rejects multi-segment string aliases', () => {
      expect(() =>
        deriveTrailCliCommandRendering({
          cli: {
            aliases: ['wayfind find'],
          },
          id: 'wayfind.search',
        })
      ).toThrow(
        'CLI command alias for trail "wayfind.search" must be a single command segment'
      );
    });

    test('records surface-owned aliases separately from trail-owned aliases', () => {
      const rendering = deriveTrailCliCommandRendering(
        {
          cli: {
            aliases: ['find'],
          },
          id: 'wayfind.search',
        },
        { aliases: [['wf', 'search']] }
      );

      expect(rendering.routes.map((route) => route.source)).toEqual([
        'derived',
        'trail',
        'surface',
      ]);
    });

    test('derives top-level shortcuts for static auth.login and auth.logout unless disabled', () => {
      const loginRendering = deriveTrailCliCommandRendering({
        id: 'auth.login',
        meta: { [AUTH_LOGIN_META_KEY]: { clientId: 'native' } },
      });
      expect(loginRendering.routes).toEqual([
        {
          kind: 'canonical',
          path: ['auth', 'login'],
          source: 'derived',
          target: 'auth.login',
        },
        {
          kind: 'alias',
          path: ['login'],
          source: 'derived',
          target: 'auth.login',
        },
      ]);

      const logoutRendering = deriveTrailCliCommandRendering({
        id: 'auth.logout',
        meta: { [AUTH_LOGIN_META_KEY]: { clientId: 'native' } },
      });
      expect(logoutRendering.routes).toContainEqual({
        kind: 'alias',
        path: ['logout'],
        source: 'derived',
        target: 'auth.logout',
      });

      const optedOut = deriveTrailCliCommandRendering(
        {
          id: 'auth.login',
          meta: { [AUTH_LOGIN_META_KEY]: { clientId: 'native' } },
        },
        { cliShortcuts: false }
      );
      expect(optedOut.routes).toEqual([
        {
          kind: 'canonical',
          path: ['auth', 'login'],
          source: 'derived',
          target: 'auth.login',
        },
      ]);

      expect(
        deriveTrailCliCommandRendering({ id: 'auth.login' }).routes
      ).toEqual([
        {
          kind: 'canonical',
          path: ['auth', 'login'],
          source: 'derived',
          target: 'auth.login',
        },
      ]);

      expect(
        deriveTrailCliCommandRendering(
          {
            id: 'auth.login',
            meta: { [AUTH_LOGIN_META_KEY]: { clientId: 'native' } },
          },
          { aliases: [['login']] }
        ).routes
      ).toEqual([
        {
          kind: 'canonical',
          path: ['auth', 'login'],
          source: 'derived',
          target: 'auth.login',
        },
        {
          kind: 'alias',
          path: ['login'],
          source: 'surface',
          target: 'auth.login',
        },
      ]);

      expect(
        deriveTrailCliCommandRendering({
          cli: { aliases: [['logout']] },
          id: 'auth.logout',
          meta: { [AUTH_LOGIN_META_KEY]: { clientId: 'native' } },
        }).routes
      ).toEqual([
        {
          kind: 'canonical',
          path: ['auth', 'logout'],
          source: 'derived',
          target: 'auth.logout',
        },
        {
          kind: 'alias',
          path: ['logout'],
          source: 'trail',
          target: 'auth.logout',
        },
      ]);

      expect(
        deriveTrailCliCommandRendering({
          id: 'auth.status',
          meta: { [AUTH_LOGIN_META_KEY]: { clientId: 'native' } },
        }).routes
      ).toEqual([
        {
          kind: 'canonical',
          path: ['auth', 'status'],
          source: 'derived',
          target: 'auth.status',
        },
      ]);
    });
  });

  describe('primitive types', () => {
    test('z.string() derives string field', () => {
      const schema = z.object({ name: z.string() });
      const fields = deriveFields(schema);
      expect(fields).toHaveLength(1);
      expect(fields[0]).toMatchObject({
        label: 'Name',
        name: 'name',
        required: true,
        type: 'string',
      });
    });

    test('z.number() derives number field', () => {
      const schema = z.object({ count: z.number() });
      const fields = deriveFields(schema);
      expect(fields[0]).toMatchObject({
        name: 'count',
        required: true,
        type: 'number',
      });
    });

    test('z.boolean() derives boolean field', () => {
      const schema = z.object({ verbose: z.boolean() });
      const fields = deriveFields(schema);
      expect(fields[0]).toMatchObject({
        name: 'verbose',
        required: true,
        type: 'boolean',
      });
    });
  });

  describe('enum and multiselect', () => {
    test('z.enum() derives enum field with options', () => {
      const schema = z.object({ color: z.enum(['red', 'green', 'blue']) });
      const fields = deriveFields(schema);
      expect(fields[0]).toMatchObject({
        name: 'color',
        required: true,
        type: 'enum',
      });
      expect(fields[0]?.options).toEqual([
        { value: 'red' },
        { value: 'green' },
        { value: 'blue' },
      ]);
    });

    test('z.array(z.enum()) derives multiselect field', () => {
      const schema = z.object({
        tags: z.array(z.enum(['a', 'b', 'c'])),
      });
      const fields = deriveFields(schema);
      expect(fields[0]).toMatchObject({
        name: 'tags',
        required: true,
        type: 'multiselect',
      });
      expect(fields[0]?.options).toEqual([
        { value: 'a' },
        { value: 'b' },
        { value: 'c' },
      ]);
    });
  });

  describe('array types', () => {
    test('z.array(z.string()) derives string[] field', () => {
      const schema = z.object({ names: z.array(z.string()) });
      const fields = deriveFields(schema);
      expect(fields[0]).toMatchObject({
        name: 'names',
        options: undefined,
        required: true,
        type: 'string[]',
      });
    });

    test('z.array(z.number()) derives number[] field', () => {
      const schema = z.object({ scores: z.array(z.number()) });
      const fields = deriveFields(schema);
      expect(fields[0]).toMatchObject({
        name: 'scores',
        options: undefined,
        required: true,
        type: 'number[]',
      });
    });

    test('optional z.array(z.string()) marks not required', () => {
      const schema = z.object({ tags: z.array(z.string()).optional() });
      const fields = deriveFields(schema);
      expect(fields[0]).toMatchObject({
        name: 'tags',
        required: false,
        type: 'string[]',
      });
    });

    test('readonly z.array(z.string()) derives from the inner field shape', () => {
      const schema = z.object({
        tags: z.array(z.string()).readonly().optional().describe('Tags'),
      });
      const fields = deriveFields(schema);
      expect(fields[0]).toMatchObject({
        label: 'Tags',
        name: 'tags',
        required: false,
        type: 'string[]',
      });
    });

    test('z.array(z.string()) with default sets default value', () => {
      const schema = z.object({
        items: z.array(z.string()).default(['a', 'b']),
      });
      const fields = deriveFields(schema);
      expect(fields[0]?.required).toBe(false);
      expect(fields[0]?.type).toBe('string[]');
      expect(fields[0]?.default).toEqual(['a', 'b']);
    });

    test('z.array(z.object(...)) is omitted when it cannot be represented faithfully', () => {
      const schema = z.object({
        files: z.array(
          z.object({
            content: z.string(),
            filename: z.string(),
          })
        ),
      });

      expect(deriveFields(schema)).toEqual([]);
    });
  });

  describe('unsupported shapes', () => {
    test('nested objects are omitted when they cannot be represented faithfully', () => {
      const schema = z.object({
        filter: z.object({
          query: z.string(),
        }),
      });

      expect(deriveFields(schema)).toEqual([]);
    });
  });

  describe('modifiers', () => {
    test('.describe() sets label', () => {
      const schema = z.object({
        name: z.string().describe('Your full name'),
      });
      const fields = deriveFields(schema);
      expect(fields[0]?.label).toBe('Your full name');
    });

    test('.default() sets default and marks not required', () => {
      const schema = z.object({
        port: z.number().default(3000),
      });
      const fields = deriveFields(schema);
      expect(fields[0]?.required).toBe(false);
      expect(fields[0]?.default).toBe(3000);
    });

    test('.optional() marks not required', () => {
      const schema = z.object({
        nickname: z.string().optional(),
      });
      const fields = deriveFields(schema);
      expect(fields[0]?.required).toBe(false);
    });

    test('.nullable() keeps the field type and stays required', () => {
      const schema = z.object({
        level: z.enum(['easy', 'hard']).nullable().describe('Level'),
        note: z.string().nullable().default(null),
      });
      const [level, note] = deriveFields(schema);
      expect(level).toMatchObject({
        label: 'Level',
        nullable: true,
        options: [{ value: 'easy' }, { value: 'hard' }],
        required: true,
        type: 'enum',
      });
      expect(note).toMatchObject({
        default: null,
        nullable: true,
        required: false,
        type: 'string',
      });
    });
  });

  describe('overrides', () => {
    test('override label replaces derived label', () => {
      const schema = z.object({
        name: z.string().describe('Derived label'),
      });
      const fields = deriveFields(schema, {
        name: { label: 'Override label' },
      });
      expect(fields[0]?.label).toBe('Override label');
    });

    test('override options enrich enum values with labels and hints', () => {
      const schema = z.object({
        color: z.enum(['red', 'green', 'blue']),
      });
      const fields = deriveFields(schema, {
        color: {
          options: [
            { hint: 'Hot color', label: 'Red', value: 'red' },
            { label: 'Green', value: 'green' },
          ],
        },
      });
      expect(fields[0]?.options).toEqual([
        { hint: 'Hot color', label: 'Red', value: 'red' },
        { label: 'Green', value: 'green' },
        { value: 'blue' },
      ]);
    });
  });

  describe('sorting and edge cases', () => {
    test('derives fields through a defaulted top-level object', () => {
      const schema = z.object({ name: z.string().optional() }).default({});

      expect(deriveFields(schema)).toMatchObject([
        { name: 'name', required: false, type: 'string' },
      ]);
    });

    test('returns fields sorted by name', () => {
      const schema = z.object({
        alpha: z.string(),
        middle: z.string(),
        zebra: z.string(),
      });
      const fields = deriveFields(schema);
      expect(fields.map((f) => f.name)).toEqual(['alpha', 'middle', 'zebra']);
    });

    test('returns empty array for non-object schema', () => {
      expect(deriveFields(z.string())).toEqual([]);
    });

    test('humanizes camelCase field names', () => {
      const schema = z.object({ firstName: z.string() });
      const fields = deriveFields(schema);
      expect(fields[0]?.label).toBe('First Name');
    });
  });
});

describe('derive numeric enum options', () => {
  enum Level {
    Low = 1,
    High = 2,
  }

  test('offers the accepted numbers and keeps them as input values', () => {
    const expected = [
      { input: 1, value: '1' },
      { input: 2, value: '2' },
    ];
    const fields = deriveFields(
      z.object({ level: z.enum(Level), levels: z.array(z.enum(Level)) })
    );
    expect(fields.map(({ name, options }) => ({ name, options }))).toEqual([
      { name: 'level', options: expected },
      { name: 'levels', options: expected },
    ]);
  });

  test('labels from overrides match the text form', () => {
    const [field] = deriveFields(z.object({ level: z.enum(Level) }), {
      level: { options: [{ label: 'Low', value: '1' }] },
    });
    expect(field?.options?.[0]).toMatchObject({
      input: 1,
      label: 'Low',
      value: '1',
    });
  });
});
