import { MCP_TOOL_ERROR_META_KEY } from '@ontrails/mcp';

import type { CliHarnessResult } from './harness-cli.js';
import type { HttpHarnessResult } from './harness-http.js';
import type { McpHarnessResult } from './harness-mcp.js';
import type { RpcHarnessResult } from './harness-rpc.js';
import type { NormalizedSurfaceParityResult } from './surface-parity.js';

export const isObjectRecord = (
  value: unknown
): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const readTextContent = (content: unknown): string | undefined => {
  if (!Array.isArray(content)) {
    return undefined;
  }
  const firstText = content.find(
    (item): item is { readonly text: string; readonly type: string } =>
      isObjectRecord(item) &&
      item['type'] === 'text' &&
      typeof item['text'] === 'string'
  );
  return firstText?.text;
};

const parseJsonText = (text: string | undefined): unknown => {
  if (text === undefined) {
    return undefined;
  }
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

const structuredContentValue = (
  structuredContent: Record<string, unknown> | undefined
): unknown => {
  if (structuredContent === undefined) {
    return undefined;
  }
  const keys = Object.keys(structuredContent);
  return keys.length === 1 && keys[0] === 'data'
    ? structuredContent['data']
    : structuredContent;
};

export const normalizeCliResult = (
  result: CliHarnessResult
): NormalizedSurfaceParityResult =>
  result.exitCode === 0
    ? { ok: true, value: result.json }
    : {
        error: {
          category: result.error?.category ?? 'internal',
          code: result.error?.code ?? 'InternalError',
        },
        ok: false,
      };

export const normalizeHttpResult = (
  result: HttpHarnessResult
): NormalizedSurfaceParityResult =>
  result.ok
    ? { ok: true, value: result.data }
    : {
        error: {
          category: result.error?.category ?? 'internal',
          code: result.error?.code ?? 'InternalError',
        },
        ok: false,
      };

const readMcpError = (
  result: McpHarnessResult
): { readonly category: string; readonly code: string } => {
  const errorMeta = result.meta?.[MCP_TOOL_ERROR_META_KEY];
  if (isObjectRecord(errorMeta)) {
    return {
      category:
        typeof errorMeta['category'] === 'string'
          ? errorMeta['category']
          : 'internal',
      code:
        typeof errorMeta['name'] === 'string'
          ? errorMeta['name']
          : 'InternalError',
    };
  }
  return { category: 'internal', code: 'InternalError' };
};

export const normalizeMcpResult = (
  result: McpHarnessResult
): NormalizedSurfaceParityResult =>
  result.isError
    ? { error: readMcpError(result), ok: false }
    : {
        ok: true,
        value:
          result.structuredContent === undefined
            ? parseJsonText(readTextContent(result.content))
            : structuredContentValue(result.structuredContent),
      };

export const normalizeMcpTrailheadResult = (
  result: NormalizedSurfaceParityResult,
  trailId: string
): NormalizedSurfaceParityResult => {
  if (!result.ok) {
    return result;
  }
  if (
    !isObjectRecord(result.value) ||
    result.value['trail'] !== trailId ||
    !Object.hasOwn(result.value, 'output')
  ) {
    throw new Error(
      `Surface parity: MCP trailhead did not preserve selected trail identity for "${trailId}"`
    );
  }
  return { ok: true, value: result.value['output'] };
};

export const normalizeRpcResult = (
  result: RpcHarnessResult
): NormalizedSurfaceParityResult => {
  if (result.ok) {
    return { ok: true, value: result.result };
  }
  const data = result.error?.data;
  const facts = isObjectRecord(data) ? data : undefined;
  return {
    error: {
      category:
        typeof facts?.['category'] === 'string'
          ? facts['category']
          : 'internal',
      code:
        typeof facts?.['name'] === 'string' ? facts['name'] : 'InternalError',
    },
    ok: false,
  };
};
