import { statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';

import type {
  ProjectAwareWardenRule,
  TopoAwareWardenRule,
  WardenDiagnostic,
  WardenRuleMetadata,
  WardenRule,
} from './rules/types.js';

const PROJECT_WARDEN_RULES_FILE = '.trails/rules.ts';
const PROJECT_WARDEN_RULES_DIR = '.trails/rules';
const LEGACY_PROJECT_WARDEN_RULES_DIR = 'trails/warden/rules';

/**
 * Warden rules loaded from an app's own rule files, with any load diagnostics.
 */
export interface ProjectWardenRules {
  readonly diagnostics: readonly WardenDiagnostic[];
  readonly sourceRules: readonly WardenRule[];
  readonly topoRules: readonly TopoAwareWardenRule[];
}

interface RuleModule {
  readonly default?: unknown;
  readonly rule?: unknown;
  readonly rules?: unknown;
  readonly sourceRule?: unknown;
  readonly sourceRules?: unknown;
  readonly topoRule?: unknown;
  readonly topoRules?: unknown;
}

interface ProjectRuleModulePaths {
  readonly diagnostics: readonly WardenDiagnostic[];
  readonly files: readonly string[];
}

interface LoadedRuleFile extends ProjectWardenRules {
  readonly filePath: string;
}

const diagnostic = (message: string, filePath: string): WardenDiagnostic => ({
  filePath,
  line: 1,
  message,
  rule: 'project-warden-rules',
  severity: 'error',
});

const RULE_SEVERITIES: ReadonlySet<unknown> = new Set(['error', 'warn']);

/** Explain why a value is not a rule with the given check method, or null. */
const explainInvalidRule = (
  value: unknown,
  method: 'check' | 'checkTopo'
): string | null => {
  if (typeof value !== 'object' || value === null) {
    return 'it is not a rule object';
  }
  const maybe = value as Record<string, unknown>;
  if (typeof maybe['name'] !== 'string') {
    return 'name must be a string';
  }
  if (typeof maybe['description'] !== 'string') {
    return 'description must be a string';
  }
  if (!RULE_SEVERITIES.has(maybe['severity'])) {
    return `severity must be 'error' or 'warn', not ${JSON.stringify(maybe['severity']) ?? 'undefined'}`;
  }
  if (typeof maybe[method] === 'function') {
    return null;
  }
  if (method === 'check' && typeof maybe['checkTopo'] === 'function') {
    return 'it has checkTopo, so export it as topoRule or in topoRules';
  }
  if (method === 'checkTopo' && typeof maybe['check'] === 'function') {
    return 'it has check, so export it as rule or in rules';
  }
  return `${method} must be a function`;
};

const isSourceRule = (value: unknown): value is WardenRule =>
  explainInvalidRule(value, 'check') === null;

const isTopoRule = (value: unknown): value is TopoAwareWardenRule =>
  explainInvalidRule(value, 'checkTopo') === null;

const defaultProjectRuleDepth = (
  tier: WardenRuleMetadata['tier']
): WardenRuleMetadata['depth'] => {
  if (tier === 'topo-aware') {
    return 'topo';
  }
  if (tier === 'project-static') {
    return 'project';
  }
  return 'source';
};

const defaultProjectRuleMetadata = (
  rule: { readonly description: string },
  tier: WardenRuleMetadata['tier']
): WardenRuleMetadata => ({
  concern: 'general',
  depth: defaultProjectRuleDepth(tier),
  invariant: rule.description,
  lifecycle: { state: 'durable' },
  scope: 'repo-local',
  tier,
});

const isProjectAwareSourceRule = (
  rule: WardenRule
): rule is ProjectAwareWardenRule =>
  'checkWithContext' in rule && typeof rule.checkWithContext === 'function';

/**
 * Copy a rule and give it default metadata.
 *
 * Every field is read by name and every method keeps its `this`, so a rule can
 * be a class instance, whose methods and accessors a spread would leave out.
 */
const withSourceRuleMetadata = (rule: WardenRule): WardenRule => {
  const { description, name, severity, sourceKinds } = rule;
  const shared = {
    check: rule.check.bind(rule),
    description,
    name,
    severity,
    ...(sourceKinds === undefined ? {} : { sourceKinds }),
  };
  if (!isProjectAwareSourceRule(rule)) {
    return {
      ...rule,
      ...shared,
      metadata:
        rule.metadata ?? defaultProjectRuleMetadata(rule, 'source-static'),
    };
  }
  const projectRule: ProjectAwareWardenRule = {
    ...rule,
    ...shared,
    checkWithContext: rule.checkWithContext.bind(rule),
    metadata:
      rule.metadata ?? defaultProjectRuleMetadata(rule, 'project-static'),
    ...(rule.checkProject === undefined
      ? {}
      : { checkProject: rule.checkProject.bind(rule) }),
  };
  return projectRule;
};

const withTopoRuleMetadata = (
  rule: TopoAwareWardenRule
): TopoAwareWardenRule => ({
  ...rule,
  checkTopo: rule.checkTopo.bind(rule),
  description: rule.description,
  metadata: rule.metadata ?? defaultProjectRuleMetadata(rule, 'topo-aware'),
  name: rule.name,
  severity: rule.severity,
});

interface RuleCandidate {
  /** Where the module exports the value, such as `rules[1]`. */
  readonly label: string;
  readonly value: unknown;
}

const SOURCE_RULE_EXPORTS = [
  'default',
  'rule',
  'rules',
  'sourceRule',
  'sourceRules',
] as const satisfies readonly (keyof RuleModule)[];

const TOPO_RULE_EXPORTS = [
  'topoRule',
  'topoRules',
] as const satisfies readonly (keyof RuleModule)[];

const collectRuleCandidates = (
  module: RuleModule,
  exportNames: readonly (keyof RuleModule)[]
): readonly RuleCandidate[] =>
  exportNames.flatMap((exportName) => {
    // An export that is present but undefined is a mistake to report, not an
    // absent one, so presence is checked before the value.
    if (!(exportName in module)) {
      return [];
    }
    const exported = module[exportName];
    const values = Array.isArray(exported) ? exported : [exported];
    return values.map((value: unknown, index) => ({
      label: Array.isArray(exported)
        ? `${exportName}[${String(index)}]`
        : exportName,
      value,
    }));
  });

const candidateRuleName = (value: unknown): string | undefined => {
  const name =
    typeof value === 'object' && value !== null
      ? (value as { readonly name?: unknown }).name
      : undefined;
  return typeof name === 'string' ? name : undefined;
};

const invalidRuleDiagnostics = (
  candidates: readonly RuleCandidate[],
  method: 'check' | 'checkTopo',
  filePath: string
): readonly WardenDiagnostic[] =>
  candidates.flatMap(({ label, value }) => {
    const reason = explainInvalidRule(value, method);
    if (reason === null) {
      return [];
    }
    const name = candidateRuleName(value);
    const subject = name === undefined ? label : `${label} ("${name}")`;
    return [
      diagnostic(
        `Project Warden rule ${subject} was not loaded: ${reason}.`,
        filePath
      ),
    ];
  });

const isFile = (path: string): boolean => {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
};

const isDirectory = (path: string): boolean => {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
};

const collectProjectRuleFiles = (rootDir: string): readonly string[] => {
  const files: string[] = [];
  const rulesFile = join(rootDir, PROJECT_WARDEN_RULES_FILE);
  const rulesDir = join(rootDir, PROJECT_WARDEN_RULES_DIR);

  if (isFile(rulesFile)) {
    files.push(rulesFile);
  }

  if (!isDirectory(rulesDir)) {
    return files;
  }

  const glob = new Bun.Glob('*.ts');
  files.push(
    ...[...glob.scanSync({ cwd: rulesDir, onlyFiles: true })]
      .filter(
        (entry) =>
          !entry.endsWith('.test.ts') && !basename(entry).startsWith('_')
      )
      .map((entry) => join(rulesDir, entry))
  );
  return files.toSorted((left, right) => left.localeCompare(right));
};

const collectProjectRuleModulePaths = (
  rootDir: string
): ProjectRuleModulePaths => {
  const diagnostics: WardenDiagnostic[] = [];
  const legacyRulesDir = join(rootDir, LEGACY_PROJECT_WARDEN_RULES_DIR);

  if (isDirectory(legacyRulesDir)) {
    diagnostics.push(
      diagnostic(
        'Project Warden rules moved from trails/warden/rules to .trails/rules.ts or direct .trails/rules/*.ts files.',
        legacyRulesDir
      )
    );
  }

  return {
    diagnostics,
    files: collectProjectRuleFiles(rootDir),
  };
};

const loadRuleFile = async (filePath: string): Promise<LoadedRuleFile> => {
  let module: RuleModule;
  try {
    module = (await import(pathToFileURL(filePath).href)) as RuleModule;
  } catch (error) {
    return {
      diagnostics: [
        diagnostic(
          error instanceof Error
            ? `Failed to load project Warden rule module: ${error.message}`
            : 'Failed to load project Warden rule module.',
          filePath
        ),
      ],
      filePath,
      sourceRules: [],
      topoRules: [],
    };
  }

  const sourceCandidates = collectRuleCandidates(module, SOURCE_RULE_EXPORTS);
  const topoCandidates = collectRuleCandidates(module, TOPO_RULE_EXPORTS);
  const diagnostics =
    sourceCandidates.length + topoCandidates.length === 0
      ? [
          diagnostic(
            'Project Warden rule module must export a WardenRule or TopoAwareWardenRule.',
            filePath
          ),
        ]
      : [
          ...invalidRuleDiagnostics(sourceCandidates, 'check', filePath),
          ...invalidRuleDiagnostics(topoCandidates, 'checkTopo', filePath),
        ];

  return {
    diagnostics,
    filePath,
    sourceRules: sourceCandidates
      .map(({ value }) => value)
      .filter(isSourceRule)
      .map(withSourceRuleMetadata),
    topoRules: topoCandidates
      .map(({ value }) => value)
      .filter(isTopoRule)
      .map(withTopoRuleMetadata),
  };
};

const duplicateRuleDiagnostics = (
  loaded: readonly LoadedRuleFile[]
): readonly WardenDiagnostic[] => {
  const seen = new Map<string, string>();
  const diagnostics: WardenDiagnostic[] = [];

  for (const result of loaded) {
    for (const rule of [...result.sourceRules, ...result.topoRules]) {
      const previousFilePath = seen.get(rule.name);
      if (previousFilePath === undefined) {
        seen.set(rule.name, result.filePath);
        continue;
      }
      diagnostics.push(
        diagnostic(
          `Duplicate project Warden rule id "${rule.name}" also exported from "${previousFilePath}". Project-local rule ids must be unique.`,
          result.filePath
        )
      );
    }
  }

  return diagnostics;
};

/**
 * Load the Warden rules an app keeps in `.trails/rules.ts` or
 * `.trails/rules/*.ts`.
 */
export const loadProjectWardenRules = async (
  rootDir: string
): Promise<ProjectWardenRules> => {
  const collected = collectProjectRuleModulePaths(rootDir);
  const { files } = collected;
  const loaded = await Promise.all(files.map(loadRuleFile));

  return {
    diagnostics: [
      ...collected.diagnostics,
      ...loaded.flatMap((result) => result.diagnostics),
      ...duplicateRuleDiagnostics(loaded),
    ],
    sourceRules: loaded.flatMap((result) => result.sourceRules),
    topoRules: loaded.flatMap((result) => result.topoRules),
  };
};
