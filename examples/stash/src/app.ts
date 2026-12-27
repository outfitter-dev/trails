/**
 * stash application — wires trails, signals, and resources into a topo.
 */

import { createCloudflareOverlay } from '@ontrails/cloudflare';
import { surfaceOverlay, topo } from '@ontrails/core';
import { createDeployOverlay } from '@ontrails/deploy';

import { DB_BINDING, FILES_BINDING } from './host.js';
import { auth } from './resources/auth.js';
import { db } from './resources/db.js';
import { files } from './resources/files.js';
import * as snippetSignals from './signals/snippet-signals.js';
import * as fileTrails from './trails/file.js';
import * as forkTrails from './trails/fork.js';
import * as reconcileTrails from './trails/reconcile.js';
import * as revisionTrails from './trails/revision.js';
import * as searchTrails from './trails/search.js';
import * as snippetTrails from './trails/snippet.js';
import * as starTrails from './trails/star.js';
import * as tokenTrails from './trails/token.js';
import * as userTrails from './trails/user.js';

export const graph = topo(
  {
    description: 'Self-hosted gists: snippets with immutable revisions',
    name: 'stash',
    version: '0.1.0',
  },
  { auth, db, files },
  snippetSignals,
  snippetTrails,
  revisionTrails,
  forkTrails,
  starTrails,
  searchTrails,
  fileTrails,
  tokenTrails,
  userTrails,
  reconcileTrails
);

// `auth` looks tokens up in the store. On Workers the owner's token is a secret.
const secrets = { [auth.id]: ['STASH_OWNER_TOKEN'] };

/**
 * Facts and bindings that `trails compile` embeds in `trails.lock`.
 *
 * The app-authored surface bindings land under `overlays.surfaces`, so the four
 * MCP trailheads are lock-visible facts. The call-site map in `mcp-options.ts`
 * overrides these defaults at runtime with richer metadata (descriptions) over
 * the same member trails.
 */
export const trailsOverlays = [
  createDeployOverlay({}, { secrets }),
  createCloudflareOverlay(
    {},
    {
      bindings: { [db.id]: DB_BINDING, [files.id]: FILES_BINDING },
      secrets,
    }
  ),
  surfaceOverlay({
    mcp: {
      account: ['token.create', 'token.list', 'token.revoke', 'user.me'],
      history: ['revision.list', 'revision.get', 'revision.diff', 'file.raw'],
      search: ['search.query'],
      snippets: [
        'snippet.create',
        'snippet.get',
        'snippet.list',
        'snippet.update',
        'snippet.delete',
        'snippet.fork',
        'snippet.star',
        'snippet.unstar',
      ],
    },
  }),
];
