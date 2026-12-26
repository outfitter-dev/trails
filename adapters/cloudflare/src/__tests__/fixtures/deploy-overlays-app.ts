import { cloudflareOverlay } from '@ontrails/cloudflare';
import { topo } from '@ontrails/core';
import { deployOverlay } from '@ontrails/deploy';

export const app = topo('deploy-overlays', {});
export const trailsOverlays = [deployOverlay, cloudflareOverlay];
