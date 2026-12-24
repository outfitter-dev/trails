import { describe, expect, test } from 'bun:test';

import type { WardenReport } from '../cli.js';
import {
  formatGitHubAnnotations,
  formatJson,
  formatSummary,
} from '../formatters.js';

const cleanReport: WardenReport = {
  diagnostics: [],
  drift: { committedHash: 'abc', currentHash: 'abc', stale: false },
  errorCount: 0,
  passed: true,
  warnCount: 0,
};

const reportWithDiagnostics: WardenReport = {
  diagnostics: [
    {
      filePath: 'packages/core/src/result.ts',
      fix: {
        class: 'term-rewrite',
        reason: 'Retired term needs a reviewed migration.',
        safety: 'review',
      },
      guidance: {
        commands: ['bun test packages/core'],
        docs: [{ label: 'Trail Rules', path: 'AGENTS.md#trail-rules' }],
        relatedRules: ['implementation-returns-result'],
        steps: ['Return Result.err() instead of throwing.'],
        summary:
          'Convert thrown failures in implementations into Result.err().',
      },
      line: 42,
      message: 'Throw statement found in implementation',
      rule: 'no-throw-in-implementation',
      severity: 'error',
    },
    {
      filePath: 'packages/core/src/trails.ts',
      line: 15,
      message: 'Trail "entity.show" has no output schema',
      rule: 'require-output-schema',
      severity: 'warn',
    },
  ],
  drift: null,
  errorCount: 1,
  passed: false,
  warnCount: 1,
};

const reportWithDrift: WardenReport = {
  diagnostics: [],
  drift: { committedHash: 'abc', currentHash: 'def', stale: true },
  errorCount: 0,
  passed: false,
  warnCount: 0,
};

describe('formatGitHubAnnotations', () => {
  test('produces empty string for clean report', () => {
    expect(formatGitHubAnnotations(cleanReport)).toBe('');
  });

  test('maps error severity to ::error', () => {
    const output = formatGitHubAnnotations(reportWithDiagnostics);
    expect(output).toContain(
      '::error file=packages/core/src/result.ts,line=42::no-throw-in-implementation:'
    );
  });

  test('maps warn severity to ::warning', () => {
    const output = formatGitHubAnnotations(reportWithDiagnostics);
    expect(output).toContain(
      '::warning file=packages/core/src/trails.ts,line=15::require-output-schema:'
    );
  });

  test('emits drift as a single ::error annotation', () => {
    const output = formatGitHubAnnotations(reportWithDrift);
    expect(output).toContain('::error::drift: trails.lock is stale');
  });

  test('produces one line per diagnostic', () => {
    const lines = formatGitHubAnnotations(reportWithDiagnostics)
      .split('\n')
      .filter(Boolean);
    expect(lines).toHaveLength(2);
  });

  test('keeps a multi-line message in one annotation', () => {
    const diagnostic = {
      filePath: 'src/a,b:c.ts',
      line: 3,
      message: 'Trail "a\r\nb" is 100% done: yes, really',
      rule: 'project-rule',
      severity: 'warn',
    } as const;
    const output = formatGitHubAnnotations({
      ...cleanReport,
      diagnostics: [diagnostic],
      fixes: {
        applied: 1,
        filesChanged: 1,
        proposed: [diagnostic],
        skipped: 0,
      },
    });
    expect(output.split('\n')).toEqual([
      '::warning file=src/a%2Cb%3Ac.ts,line=3::project-rule: Trail "a%0D%0Ab" is 100%25 done: yes, really',
      '::notice file=src/a%2Cb%3Ac.ts,line=3::project-rule: would fix: Trail "a%0D%0Ab" is 100%25 done: yes, really',
    ]);
  });

  test('keeps multi-line drift details in one annotation', () => {
    const drift = { committedHash: 'abc', currentHash: 'def', stale: true };
    expect(
      formatGitHubAnnotations({
        ...cleanReport,
        drift: { ...drift, blockedReason: 'first\nsecond' },
      })
    ).toBe('::error::drift: first%0Asecond');
    expect(
      formatGitHubAnnotations({
        ...cleanReport,
        drift: { ...drift, driftedOverlayNamespaces: ['one\ntwo'] },
      })
    ).toContain('overlay namespaces: one%0Atwo');
  });
});

describe('formatJson', () => {
  test('produces valid JSON', () => {
    const parsed = JSON.parse(formatJson(cleanReport));
    expect(parsed).toBeDefined();
  });

  test('includes passed status', () => {
    const parsed = JSON.parse(formatJson(cleanReport));
    expect(parsed.passed).toBe(true);
  });

  test('includes summary counts', () => {
    const parsed = JSON.parse(formatJson(reportWithDiagnostics));
    expect(parsed.summary).toEqual({
      errors: 1,
      suggestions: 0,
      warnings: 1,
    });
  });

  test('includes diagnostics array', () => {
    const parsed = JSON.parse(formatJson(reportWithDiagnostics));
    expect(parsed.diagnostics).toHaveLength(2);
    expect(parsed.diagnostics[0].rule).toBe('no-throw-in-implementation');
  });

  test('exposes diagnostic guidance as structured JSON', () => {
    const parsed = JSON.parse(formatJson(reportWithDiagnostics));
    expect(parsed.diagnostics[0].guidance).toMatchObject({
      commands: ['bun test packages/core'],
      docs: [{ label: 'Trail Rules', path: 'AGENTS.md#trail-rules' }],
      relatedRules: ['implementation-returns-result'],
      steps: ['Return Result.err() instead of throwing.'],
      summary: 'Convert thrown failures in implementations into Result.err().',
    });
    expect(parsed.diagnostics[1].guidance).toBeUndefined();
  });

  test('exposes diagnostic fix metadata as structured JSON', () => {
    const parsed = JSON.parse(formatJson(reportWithDiagnostics));
    expect(parsed.diagnostics[0].fix).toMatchObject({
      class: 'term-rewrite',
      reason: 'Retired term needs a reviewed migration.',
      safety: 'review',
    });
    expect(parsed.diagnostics[1].fix).toBeUndefined();
  });

  test('includes null drift when absent', () => {
    const parsed = JSON.parse(formatJson(reportWithDiagnostics));
    expect(parsed.drift).toBeNull();
  });

  test('includes drift result when present', () => {
    const parsed = JSON.parse(formatJson(reportWithDrift));
    expect(parsed.drift.stale).toBe(true);
  });
});

describe('formatSummary', () => {
  test('includes markdown heading', () => {
    expect(formatSummary(cleanReport)).toContain('## Warden Report');
  });

  test('shows PASS for clean report', () => {
    expect(formatSummary(cleanReport)).toContain('**Result: PASS**');
  });

  test('shows FAIL for failing report', () => {
    expect(formatSummary(reportWithDiagnostics)).toContain('**Result: FAIL**');
  });

  test('groups errors under ### Errors heading', () => {
    const output = formatSummary(reportWithDiagnostics);
    expect(output).toContain('### Errors');
    expect(output).toContain('no-throw-in-implementation');
  });

  test('groups warnings under ### Warnings heading', () => {
    const output = formatSummary(reportWithDiagnostics);
    expect(output).toContain('### Warnings');
    expect(output).toContain('require-output-schema');
  });

  test('includes file:line in backticks', () => {
    const output = formatSummary(reportWithDiagnostics);
    expect(output).toContain('`packages/core/src/result.ts:42`');
  });

  test('renders guidance next steps when present', () => {
    const output = formatSummary(reportWithDiagnostics);
    expect(output).toContain(
      'Next: Convert thrown failures in implementations into Result.err().'
    );
    expect(output).toContain('Docs: [Trail Rules](AGENTS.md#trail-rules)');
    expect(output).toContain('Commands: `bun test packages/core`');
    expect(output).not.toContain(
      'Trail "entity.show" has no output schema\n  - Next:'
    );
  });

  test('includes drift section when stale', () => {
    const output = formatSummary(reportWithDrift);
    expect(output).toContain('### Drift');
    expect(output).toContain('trails.lock is stale');
  });

  test('omits drift section when clean', () => {
    expect(formatSummary(cleanReport)).not.toContain('### Drift');
  });
});
