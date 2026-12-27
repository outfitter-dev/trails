import { describe, expect, test } from 'bun:test';
import { trail, Result } from '@ontrails/core';
import { z } from 'zod';

import {
  destroyWithoutPermit,
  writeWithoutPermit,
  scopeNamingConsistency,
  orphanScopeDetection,
  validatePermits,
} from '../rules.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const emptyInput = z.object({});
const noopRun = () => Result.ok({});

// ---------------------------------------------------------------------------
// destroyWithoutPermit
// ---------------------------------------------------------------------------

describe('destroyWithoutPermit', () => {
  test('error when destroy trail has no permit', () => {
    const t = trail('user.delete', {
      implementation: noopRun,
      input: emptyInput,
      intent: 'destroy',
    });
    const diagnostics = destroyWithoutPermit([t]);
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      message: expect.stringContaining('destroy'),
      rule: 'destroyWithoutPermit',
      severity: 'error',
      trailId: 'user.delete',
    });
  });

  test('no diagnostic when destroy trail has a scoped permit', () => {
    const t = trail('user.delete', {
      implementation: noopRun,
      input: emptyInput,
      intent: 'destroy',
      permit: { scopes: ['user:delete'] },
    });
    const diagnostics = destroyWithoutPermit([t]);
    expect(diagnostics).toHaveLength(0);
  });

  test('error when destroy trail has permit: public', () => {
    const t = trail('user.delete', {
      implementation: noopRun,
      input: emptyInput,
      intent: 'destroy',
      permit: 'public',
    });
    const diagnostics = destroyWithoutPermit([t]);
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      rule: 'destroyWithoutPermit',
      severity: 'error',
      trailId: 'user.delete',
    });
    expect(diagnostics[0]?.message).toContain("declares permit: 'public'");
  });
});

// ---------------------------------------------------------------------------
// writeWithoutPermit
// ---------------------------------------------------------------------------

describe('writeWithoutPermit', () => {
  test('warning when write trail has no permit', () => {
    const t = trail('user.create', {
      implementation: noopRun,
      input: emptyInput,
    });
    const diagnostics = writeWithoutPermit([t]);
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      rule: 'writeWithoutPermit',
      severity: 'warn',
      trailId: 'user.create',
    });
  });

  test('no warning when write trail has permit: public', () => {
    const t = trail('user.create', {
      implementation: noopRun,
      input: emptyInput,
      permit: 'public',
    });
    const diagnostics = writeWithoutPermit([t]);
    expect(diagnostics).toHaveLength(0);
  });

  test('warning when trail has no intent (defaults to write)', () => {
    const t = trail('user.update', {
      implementation: noopRun,
      input: emptyInput,
    });
    // Override intent to undefined to simulate a manually constructed trail
    const noIntent = { ...t, intent: undefined } as unknown as ReturnType<
      typeof trail
    >;
    const diagnostics = writeWithoutPermit([noIntent]);
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      rule: 'writeWithoutPermit',
      severity: 'warn',
      trailId: 'user.update',
    });
  });

  test('no diagnostic for read trail without permit', () => {
    const t = trail('user.list', {
      implementation: noopRun,
      input: emptyInput,
      intent: 'read',
    });
    const diagnostics = writeWithoutPermit([t]);
    expect(diagnostics).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// scopeNamingConsistency
// ---------------------------------------------------------------------------

describe('scopeNamingConsistency', () => {
  test('scope user:write passes naming check', () => {
    const t = trail('user.update', {
      implementation: noopRun,
      input: emptyInput,
      permit: { scopes: ['user:write'] },
    });
    const diagnostics = scopeNamingConsistency([t]);
    expect(diagnostics).toHaveLength(0);
  });

  test('warning for scope without colon', () => {
    const t = trail('admin.panel', {
      implementation: noopRun,
      input: emptyInput,
      permit: { scopes: ['admin'] },
    });
    const diagnostics = scopeNamingConsistency([t]);
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      message: expect.stringContaining('admin'),
      rule: 'scopeNamingConsistency',
      severity: 'warn',
      trailId: 'admin.panel',
    });
  });
});

// ---------------------------------------------------------------------------
// orphanScopeDetection
// ---------------------------------------------------------------------------

describe('orphanScopeDetection', () => {
  const requiring = (id: string, ...scopes: string[]) =>
    trail(id, {
      implementation: noopRun,
      input: emptyInput,
      permit: { scopes },
    });

  test('an app with one trail for each scope is clean', () => {
    expect(
      orphanScopeDetection([
        requiring('peak.show', 'peak:read'),
        requiring('peak.add', 'peak:write'),
        requiring('peak.remove', 'peak:delete'),
        requiring('repo.lint', 'repo:lint'),
        requiring('repo.list', 'repo:list'),
      ])
    ).toEqual([]);
  });

  test('reports a scope that misspells another scope in the topo', () => {
    expect(
      orphanScopeDetection([
        requiring('peak.rename', 'peak:wirte'),
        requiring('peak.add', 'peak:write'),
      ])
    ).toEqual([
      {
        message:
          'Scope "peak:wirte" on trail "peak.rename" looks like a misspelling of "peak:write"',
        rule: 'orphanScopeDetection',
        severity: 'warn',
        trailId: 'peak.rename',
      },
    ]);
  });

  test('reports a misspelled common action with no correct scope to compare', () => {
    expect(
      orphanScopeDetection([requiring('peak.add', 'peak:wirte')])
    ).toMatchObject([{ trailId: 'peak.add' }]);
  });

  test.each([
    ['an extra letter in the entity', 'peaks:read', 'peak:read'],
    ['a missing letter in the action', 'report:exprt', 'report:export'],
    ['a changed letter in the action', 'report:expert', 'report:export'],
  ])('reports %s once', (_case, wrong, right) => {
    const found = orphanScopeDetection([
      requiring('first', right),
      requiring('second', right),
      requiring('third', wrong),
    ]);
    expect(found).toHaveLength(1);
    expect(found[0]?.message).toContain(`"${wrong}"`);
  });

  test('no warning for a scope that several trails share', () => {
    expect(
      orphanScopeDetection([
        requiring('user.read', 'user:read'),
        requiring('user.profile', 'user:read'),
      ])
    ).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// validatePermits
// ---------------------------------------------------------------------------

/* oxlint-disable max-statements -- integration test validates all rules fire */
describe('validatePermits', () => {
  test('runs all rules and aggregates diagnostics', () => {
    const destroyNoPerm = trail('user.delete', {
      implementation: noopRun,
      input: emptyInput,
      intent: 'destroy',
    });
    const writeNoPerm = trail('user.create', {
      implementation: noopRun,
      input: emptyInput,
    });
    const badScope = trail('admin.panel', {
      implementation: noopRun,
      input: emptyInput,
      permit: { scopes: ['admin'] },
    });
    const orphanScope = trail('analytics.export', {
      implementation: noopRun,
      input: emptyInput,
      permit: { scopes: ['analytics:wirte'] },
    });

    const diagnostics = validatePermits([
      destroyNoPerm,
      writeNoPerm,
      badScope,
      orphanScope,
    ]);

    const rules = diagnostics.map((d) => d.rule);
    expect(rules).toContain('destroyWithoutPermit');
    expect(rules).toContain('writeWithoutPermit');
    expect(rules).toContain('scopeNamingConsistency');
    expect(rules).toContain('orphanScopeDetection');
    expect(diagnostics.length).toBeGreaterThanOrEqual(4);
  });
});
