// Contract-driven testing
export { testAll } from './all.js';
export { testExamples } from './examples.js';
export { testComposes } from './composes.js';
export { testTrail } from './trail.js';
export { testContracts } from './contracts.js';
export { testDetours } from './detours.js';

// Assertions
export {
  assertErrorMatch,
  assertFullMatch,
  assertPartialMatch,
  assertSchemaMatch,
  errResultMatch,
  expectErr,
  expectOk,
  okResultMatch,
} from './assertions.js';

// Scenario testing
export { executeScenarioSteps, ref, scenario } from './scenario.js';

// Mock factories
export {
  createComposeContext,
  createTestContext,
  defaultCreatePermit,
} from './context.js';
export { createTestLogger } from './logger.js';
export { createResourceContractCases } from './resource-contract.js';
export { assertDryRunIsolated } from './resource-dry-run.js';
export { assertResourcesDrained } from './resource-lifecycle.js';

// Types
export type { CreateComposeContextOptions } from './context.js';
export type {
  ResourceContractCall,
  ResourceContractCase,
  ResourceContractExample,
  ResourceContractOptions,
  ResourceContractSubject,
} from './resource-contract.js';
export type { AssertDryRunIsolatedOptions } from './resource-dry-run.js';
export type { AssertResourcesDrainedOptions } from './resource-lifecycle.js';
export type {
  PermittedTrail,
  MinimalPermit,
  TestExecutionOptions,
} from './context.js';
export type { TestComposeOptions } from './composes.js';

export type {
  ComposeScenario,
  RefToken,
  ScenarioOptions,
  ScenarioStep,
  TestScenario,
  TestLogger,
  TestTrailContextOptions,
} from './types.js';
