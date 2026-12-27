import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { topo } from '@ontrails/core';

import { runWarden } from '../cli.js';
import { loadProjectWardenRules } from '../project-rules.js';

let root = '';

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'warden-project-rules-'));
  mkdirSync(join(root, '.trails'));
});

afterEach(() => {
  rmSync(root, { force: true, recursive: true });
});

const load = async (source: string) => {
  writeFileSync(join(root, '.trails', 'rules.ts'), source);
  const loaded = await loadProjectWardenRules(root);
  return {
    messages: loaded.diagnostics.map((diagnostic) => diagnostic.message),
    names: [...loaded.sourceRules, ...loaded.topoRules].map(
      (rule) => rule.name
    ),
  };
};

const keep =
  "const keep = { name: 'keep', description: 'd', severity: 'error', check: () => [] };";

describe('project rule exports that are not valid rules', () => {
  test.each([
    [
      'an unknown severity',
      "export const rules = [keep, { ...keep, name: 'gate', severity: 'warning' }];",
      `Project Warden rule rules[1] ("gate") was not loaded: severity must be 'error' or 'warn', not "warning".`,
    ],
    [
      'a topo rule among source rules',
      "export const rules = [keep, { name: 'gate', description: 'd', severity: 'error', checkTopo: () => [] }];",
      'Project Warden rule rules[1] ("gate") was not loaded: it has checkTopo, so export it as topoRule or in topoRules.',
    ],
    [
      'a source rule among topo rules',
      "export const rule = keep;\nexport const topoRules = [{ ...keep, name: 'gate' }];",
      'Project Warden rule topoRules[0] ("gate") was not loaded: it has check, so export it as rule or in rules.',
    ],
    [
      'a value that is not an object',
      'export const rules = [keep, undefined];',
      'Project Warden rule rules[1] was not loaded: it is not a rule object.',
    ],
    [
      'an undefined export',
      'export const rule = keep;\nexport const sourceRule = undefined;',
      'Project Warden rule sourceRule was not loaded: it is not a rule object.',
    ],
    [
      'a missing check',
      "export default { name: 'gate', description: 'd', severity: 'warn' };\nexport const rule = keep;",
      'Project Warden rule default ("gate") was not loaded: check must be a function.',
    ],
  ])('reports %s and keeps the valid rule', async (_name, exports, message) => {
    expect(await load(`${keep}\n${exports}`)).toEqual({
      messages: [message],
      names: ['keep'],
    });
  });

  test('a module that exports no rule is still reported', async () => {
    const { messages } = await load('export const helper = 1;');
    expect(messages).toEqual([
      'Project Warden rule module must export a WardenRule or TopoAwareWardenRule.',
    ]);
  });
});

describe('project rules in a run', () => {
  const run = async (rules: string) => {
    writeFileSync(join(root, '.trails', 'rules.ts'), rules);
    writeFileSync(join(root, 'note.ts'), 'export const note = 1;\n');
    const report = await runWarden({ lock: 'skip', rootDir: root });
    return report.diagnostics.map(({ filePath, message }) => ({
      file: filePath.replace(`${root}/`, ''),
      message,
    }));
  };

  test('a rule can be a class instance', async () => {
    const found = await run(`class Base {
  get name() { return 'class-rule'; }
  get severity() { return 'error'; }
  description = 'd';
  report(filePath, from) {
    return [{ filePath, line: 1, message: from, rule: this.name, severity: this.severity }];
  }
  check(_source, filePath) { return this.report(filePath, 'check'); }
}
class Aware extends Base {
  get name() { return 'class-aware-rule'; }
  checkWithContext(_source, filePath) { return this.report(filePath, 'context'); }
  checkProject() { return this.report('all', 'project'); }
}
export const rules = [new Base(), new Aware()];`);
    expect(found).toEqual([
      { file: 'all', message: 'project' },
      { file: 'note.ts', message: 'check' },
      { file: 'note.ts', message: 'context' },
    ]);
  });

  test('a topo rule can be a class instance', async () => {
    writeFileSync(
      join(root, '.trails', 'rules.ts'),
      `export class ClassTopoRule {
  get name() { return 'class-topo-rule'; }
  description = 'd';
  severity = 'warn';
  checkTopo() { return [{ filePath: this.name, line: 1, message: 'm', rule: this.name, severity: this.severity }]; }
}
export const topoRule = new ClassTopoRule();`
    );
    const { topoRules } = await loadProjectWardenRules(root);
    expect(topoRules[0]?.name).toBe('class-topo-rule');
    const found = await topoRules[0]?.checkTopo(topo('empty', {}));
    expect(found?.[0]?.filePath).toBe('class-topo-rule');
  });

  test('a rule that throws is reported and the others still run', async () => {
    const found =
      await run(`const base = { description: 'd', severity: 'warn' };
const fail = () => { throw new Error('kaput'); };
export const rules = [
  { ...base, name: 'throws', check: fail },
  { ...base, name: 'throws-in-context', check: () => [], checkWithContext: fail },
  { ...base, name: 'throws-in-project', check: () => [], checkWithContext: () => [], checkProject: fail },
  { ...base, name: 'works', check: (_source, filePath) => [{ filePath, line: 1, message: 'works', rule: 'works', severity: 'warn' }] },
];`);
    expect(found).toEqual([
      { file: '<project>', message: 'Rule "throws-in-project" threw: kaput' },
      { file: 'note.ts', message: 'Rule "throws" threw: kaput' },
      { file: 'note.ts', message: 'Rule "throws-in-context" threw: kaput' },
      { file: 'note.ts', message: 'works' },
    ]);
  });
});
