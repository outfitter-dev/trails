/**
 * How junction splits its routes, and the OpenAPI spec of the management half.
 * The Bun server and the Worker share both.
 */

import { deriveOpenApiSpec } from '@ontrails/http';

import { graph } from './app.js';

/** Served at the root. Every other trail is served under `/api`. */
export const INGRESS_TRAILS = ['webhook.receive'] as const;

export const deriveJunctionOpenApiSpec = () =>
  deriveOpenApiSpec(graph, {
    basePath: '/api',
    exclude: [...INGRESS_TRAILS],
    title: 'junction management API',
    version: '0.1.0',
  });
