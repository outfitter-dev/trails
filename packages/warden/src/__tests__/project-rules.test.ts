import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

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
