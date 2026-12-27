import { topo } from '@ontrails/core';
import {
  wayfindAdaptersTrail,
  wayfindContractTrail,
  wayfindDescribeTrail,
  wayfindEntitiesTrail,
  wayfindErrorsTrail,
  wayfindExamplesTrail,
  wayfindOverlayTrail,
  wayfindImpactTrail,
  wayfindNearbyTrail,
  wayfindOverviewTrail,
  wayfindResourcesTrail,
  wayfindSearchTrail,
  wayfindSignalsTrail,
  wayfindSurfacesTrail,
  wayfindTrailheadsTrail,
  wayfindTrailsTrail,
  wayfindVersionsTrail,
} from '@ontrails/topography';

import { operatorModule } from './app.js';
import { wayfindDiffTrail, wayfindTrail } from './trails/wayfind.js';
import { wayfindOutlineTrail } from './trails/wayfind-outline.js';

export const trailsMcpApp = topo('trails', operatorModule, {
  wayfindAdaptersTrail,
  wayfindContractTrail,
  wayfindDescribeTrail,
  wayfindDiffTrail,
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
  wayfindTrail,
  wayfindTrailheadsTrail,
  wayfindTrailsTrail,
  wayfindVersionsTrail,
});
