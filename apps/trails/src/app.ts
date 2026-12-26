import { surfaceOverlay, topo } from '@ontrails/core';
import {
  wayfindAdaptersTrail,
  wayfindEntitiesTrail,
  wayfindContractTrail,
  wayfindDescribeTrail,
  wayfindErrorsTrail,
  wayfindExamplesTrail,
  wayfindOverlayTrail,
  wayfindTrailheadsTrail,
  wayfindImpactTrail,
  wayfindNearbyTrail,
  wayfindOverviewTrail,
  wayfindResourcesTrail,
  wayfindSearchTrail,
  wayfindSignalsTrail,
  wayfindSurfacesTrail,
  wayfindTrailsTrail,
  wayfindVersionsTrail,
} from '@ontrails/topography';

import * as deployEngine from './deploy-engine.js';
import * as localState from './local-state.js';
import * as projectFiles from './project-files.js';
import * as addDeploy from './trails/add-deploy.js';
import * as addResource from './trails/add-resource.js';
import * as addSignal from './trails/add-signal.js';
import * as addSurface from './trails/add-surface.js';
import * as addTrail from './trails/add-trail.js';
import * as addVerify from './trails/add-verify.js';
import * as adapterCheck from './trails/adapter-check.js';
import * as compile from './trails/compile.js';
import * as completions from './trails/completions.js';
import * as completionsComplete from './trails/completions-complete.js';
import * as clientGenerate from './trails/client-generate.js';
import * as configExplain from './trails/config-explain.js';
import * as create from './trails/create.js';
import * as createAdapter from './trails/create-adapter.js';
import * as createScaffold from './trails/create-scaffold.js';
import * as createVersions from './trails/create-versions.js';
import * as deploy from './trails/deploy.js';
import * as deployCheck from './trails/deploy-check.js';
import * as deprecate from './trails/deprecate.js';
import * as devClean from './trails/dev-clean.js';
import * as devReset from './trails/dev-reset.js';
import * as devStats from './trails/dev-stats.js';
import * as doctor from './trails/doctor.js';
import * as draftPromote from './trails/draft-promote.js';
import * as guide from './trails/guide.js';
import * as regrade from './trails/regrade.js';
import * as releaseCheck from './trails/release-check.js';
import * as releaseSmoke from './trails/release-smoke.js';
import * as resolve from './trails/resolve.js';
import * as revise from './trails/revise.js';
import * as run from './trails/run.js';
import * as runExample from './trails/run-example.js';
import * as runExamples from './trails/run-examples.js';
import * as survey from './trails/survey.js';
import * as topoHistory from './trails/topo-history.js';
import * as topoPin from './trails/topo-pin.js';
import * as topoCommand from './trails/topo.js';
import * as topoUnpin from './trails/topo-unpin.js';
import * as validate from './trails/validate.js';
import * as warden from './trails/warden.js';
import * as wardenGuide from './trails/warden-guide.js';
import * as wayfind from './trails/wayfind.js';
import { wayfindOutlineTrail } from './trails/wayfind-outline.js';

export const operatorApp = topo(
  'trails',
  run,
  runExamples,
  runExample,
  survey,
  topoCommand,
  compile,
  resolve,
  configExplain,
  topoHistory,
  topoPin,
  topoUnpin,
  validate,
  revise,
  deprecate,
  doctor,
  devStats,
  devClean,
  devReset,
  guide,
  regrade,
  releaseCheck,
  releaseSmoke,
  draftPromote,
  adapterCheck,
  deploy,
  deployCheck,
  warden,
  wardenGuide,
  create,
  createAdapter,
  createScaffold,
  createVersions,
  deployEngine,
  localState,
  projectFiles,
  addDeploy,
  addResource,
  addSignal,
  addSurface,
  addVerify,
  addTrail,
  completions,
  completionsComplete,
  clientGenerate
);

/** Everything the operator topo registers, for a topo that adds to it. */
export const operatorModule = Object.fromEntries(
  [...operatorApp.list(), ...operatorApp.listResources()].map((item) => [
    item.id,
    item,
  ])
);

const cliWayfinderCommandTrails = {
  wayfindDiffTrail: wayfind.wayfindDiffTrail,
  wayfindFileTrail: wayfind.wayfindFileTrail,
  wayfindPatternTrail: wayfind.wayfindPatternTrail,
  wayfindQueryTrail: wayfind.wayfindQueryTrail,
  wayfindTrail: wayfind.wayfindTrail,
};

const cliWayfinderSupportTrails = {
  wayfindAdaptersTrail,
  wayfindContractTrail,
  wayfindDescribeTrail,
  wayfindEntitiesTrail,
  wayfindErrorsTrail,
  wayfindExamplesTrail,
  wayfindImpactTrail,
  wayfindNearbyTrail,
  wayfindOutlineTrail,
  wayfindOverlayTrail,
  wayfindOverviewTrail,
  wayfindResourcesTrail,
  wayfindSearchTrail,
  wayfindSignalsTrail,
  wayfindSurfacesTrail,
  wayfindTrailheadsTrail,
  wayfindTrailsTrail,
  wayfindVersionsTrail,
};

const cliWayfinderTrails = {
  ...cliWayfinderCommandTrails,
  ...cliWayfinderSupportTrails,
};

export const trailsCliIncludedTrails = [
  ...new Set([
    ...operatorApp.list().map((trailItem) => trailItem.id),
    ...Object.values(cliWayfinderCommandTrails).map(
      (trailItem) => trailItem.id
    ),
  ]),
];

export const trailsOverlays = [
  surfaceOverlay({
    cli: { diff: 'survey.diff' },
    // Authored, lockable default for the operator MCP `inspect` trailhead.
    // The call-site map in `mcp-options.ts` overrides it at runtime with
    // richer metadata (description, deferred loading) over the same members.
    mcp: {
      inspect: [
        'survey',
        'topo',
        'guide',
        'survey.brief',
        'survey.diff',
        'survey.resource',
        'survey.signal',
        'survey.surfaces',
        'survey.trail',
        'topo.history',
      ],
    },
  }),
];

export const app = topo('trails', operatorModule, cliWayfinderTrails);
