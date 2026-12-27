/**
 * Graph facts as addressable MCP resources, read through a trail that the
 * server already offers as a tool.
 */

import {
  DerivationError,
  NotFoundError,
  Result,
  ValidationError,
} from '@ontrails/core';
import type { Topo } from '@ontrails/core';

import type { McpToolRecord } from './output-rendering.js';
import type { McpResourceDefinition } from './resources.js';

/**
 * Resource URI for the graph overview, when `mcpResources.graph` answers it.
 *
 * @example
 * ```ts
 * import { MCP_GRAPH_OVERVIEW_RESOURCE_URI } from '@ontrails/mcp';
 *
 * await client.readResource({ uri: MCP_GRAPH_OVERVIEW_RESOURCE_URI });
 * ```
 */
export const MCP_GRAPH_OVERVIEW_RESOURCE_URI = 'trails://graph/overview';

const GRAPH_VIEWS = ['describe', 'contract'] as const;

/** The view a graph resource URI names. A URI without one means `describe`. */
export type McpGraphResourceView = (typeof GRAPH_VIEWS)[number];

/** What one graph resource URI asks for. */
export type McpGraphResourceRequest =
  | { readonly type: 'overview' }
  | {
      readonly type: 'entry';
      /** Entry kind from the URI, one of the configured `kinds`. */
      readonly kind: string;
      readonly id: string;
      readonly view: McpGraphResourceView;
      /** Extra facts named by `?include=`, in URI order. */
      readonly include: readonly string[];
    };

/**
 * Serve graph facts as resources by running one of the server's read trails.
 *
 * A read runs `trail` the way its tool call does, with the same permit, layers
 * and output. So a resource never says more than the tool does.
 */
export interface McpGraphResourcesConfig {
  /** Entry kinds to offer. Each one becomes a resource template. */
  readonly kinds: readonly string[];
  /** ID of a trail this server offers as a tool, with `intent: 'read'`. */
  readonly trail: string;
  /** Map a request to the trail's input. Return `undefined` to not offer it. */
  readonly input: (
    request: McpGraphResourceRequest
  ) => Readonly<Record<string, unknown>> | undefined;
}

/** A parameterized MCP resource, advertised by its URI shape. */
export interface McpResourceTemplateDefinition {
  readonly uriTemplate: string;
  readonly mimeType: string;
  readonly name: string;
  readonly description?: string | undefined;
}

/** One graph resource read, ready for the access policy and then the trail. */
export interface McpGraphResourceRead {
  readonly input: Readonly<Record<string, unknown>>;
  readonly resource: McpResourceDefinition;
}

/** List the resource template for each configured entry kind. */
export const graphResourceTemplates = (
  config: McpGraphResourcesConfig
): readonly McpResourceTemplateDefinition[] =>
  config.kinds.map((kind) => ({
    description: `Saved graph facts for one ${kind}, by ID. Add view=contract for its contract, or include=<facts> for related facts, separated by commas.`,
    mimeType: 'application/json',
    name: `Trails graph: ${kind}`,
    uriTemplate: `trails://${kind}/{id}{?view,include}`,
  }));

/** Listing for the graph overview, when the trail can answer it. */
export const graphOverviewResource = (
  config: McpGraphResourcesConfig
): McpResourceDefinition | undefined =>
  config.input({ type: 'overview' }) === undefined
    ? undefined
    : {
        description: 'Overview of the saved Trails graph.',
        mimeType: 'application/json',
        name: 'Trails graph overview',
        uri: MCP_GRAPH_OVERVIEW_RESOURCE_URI,
      };

const decodeSegment = (segment: string): string | undefined => {
  try {
    const decoded = decodeURIComponent(segment);
    // One entry has one address, so a policy that matches URIs sees every read.
    return encodeURIComponent(decoded) === segment ? decoded : undefined;
  } catch {
    return undefined;
  }
};

const isGraphView = (value: string): value is McpGraphResourceView =>
  GRAPH_VIEWS.some((view) => view === value);

const parseQuery = (
  query: string
): Result<
  {
    readonly view: McpGraphResourceView;
    readonly include: readonly string[];
  },
  Error
> => {
  const params = new URLSearchParams(query);
  const names = [...params.keys()];
  const unknown = names.find((name) => name !== 'view' && name !== 'include');
  if (unknown !== undefined) {
    return Result.err(
      new ValidationError(
        `Unknown graph resource parameter "${unknown}". Use view or include.`
      )
    );
  }
  if (new Set(names).size !== names.length) {
    return Result.err(
      new ValidationError(
        'Give each graph resource parameter once. Separate include values with commas.'
      )
    );
  }
  const view = params.get('view') ?? 'describe';
  if (!isGraphView(view)) {
    return Result.err(
      new ValidationError(
        `Unknown graph resource view "${view}". Use ${GRAPH_VIEWS.join(' or ')}.`
      )
    );
  }
  const include = (params.get('include') ?? '')
    .split(',')
    .filter((value) => value !== '');
  return Result.ok({ include, view });
};

const canonicalUri = (
  request: Extract<McpGraphResourceRequest, { type: 'entry' }>
): string => {
  const query = [
    ...(request.view === 'describe' ? [] : [`view=${request.view}`]),
    ...(request.include.length === 0
      ? []
      : [`include=${request.include.map(encodeURIComponent).join(',')}`]),
  ].join('&');
  return `trails://${request.kind}/${encodeURIComponent(request.id)}${query === '' ? '' : `?${query}`}`;
};

/** The trail behind a `trail` or `version` entry, for access policies. */
const subjectTrailId = (kind: string, id: string): string | undefined => {
  if (kind === 'trail') {
    return id;
  }
  const at = id.lastIndexOf('@');
  return kind === 'version' && at > 0 ? id.slice(0, at) : undefined;
};

/** Turn a resource URI into a trail input and the descriptor policies see. */
export const parseGraphResourceUri = (
  config: McpGraphResourcesConfig,
  uri: string
): Result<McpGraphResourceRead, Error> => {
  const missing = Result.err(new NotFoundError(`Resource ${uri} not found`));
  const overview = graphOverviewResource(config);
  if (uri === MCP_GRAPH_OVERVIEW_RESOURCE_URI) {
    const input = config.input({ type: 'overview' });
    return input === undefined || overview === undefined
      ? missing
      : Result.ok({ input, resource: overview });
  }
  const [, kind, segment, query = ''] =
    /^trails:\/\/([^/?#]+)\/([^/?#]+)(?:\?([^#]*))?$/.exec(uri) ?? [];
  const id = segment === undefined ? undefined : decodeSegment(segment);
  if (kind === undefined || id === undefined || !config.kinds.includes(kind)) {
    return missing;
  }
  const parsed = parseQuery(query);
  if (parsed.isErr()) {
    return parsed;
  }
  const request = { id, kind, type: 'entry' as const, ...parsed.value };
  const input = config.input(request);
  if (input === undefined) {
    return missing;
  }
  const trailId = subjectTrailId(kind, id);
  return Result.ok({
    input,
    resource: {
      description: `Saved graph facts for ${kind} "${id}".`,
      mimeType: 'application/json',
      name: `Trails graph: ${kind} ${id}`,
      ...(trailId === undefined ? {} : { trailId }),
      uri: canonicalUri(request),
    },
  });
};

/** Find the read trail behind graph resources, or say why it cannot serve. */
export const resolveGraphResourceRunner = (
  graph: Topo,
  tools: readonly McpToolRecord[],
  config: McpGraphResourcesConfig
): Result<NonNullable<McpToolRecord['execute']>, Error> => {
  const execute = tools.find(
    (tool) => tool.modern.trailId === config.trail && tool.execute !== undefined
  )?.execute;
  if (execute === undefined) {
    return Result.err(
      new DerivationError(
        `mcpResources.graph reads through "${config.trail}", which this server does not offer as a tool of its own. Add it to include, or name another trail.`
      )
    );
  }
  if (graph.get(config.trail)?.intent !== 'read') {
    return Result.err(
      new DerivationError(
        `mcpResources.graph reads through "${config.trail}", which does not declare intent: 'read'.`
      )
    );
  }
  return Result.ok(execute);
};
