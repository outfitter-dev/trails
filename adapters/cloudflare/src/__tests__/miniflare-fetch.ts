import type { Miniflare } from 'miniflare';

/**
 * Dispatch a fetch request against a Miniflare 5 runtime under Bun.
 *
 * Miniflare 5's `dispatchFetch()` relies on undici's `{ dispatcher }` option to
 * rewrite simulated Worker origins to the local workerd listener. Bun 1.4.x
 * shims `require('undici').fetch` with Bun's native `fetch`, which ignores
 * undici dispatchers. Sending directly to `await runtime.ready` with
 * `MF-Original-URL` preserves the logical Worker URL while hitting the live
 * workerd listener.
 */
export const dispatchMiniflareFetch = async (
  runtime: Miniflare,
  input: string | URL,
  init?: RequestInit
): Promise<Response> => {
  const entryUrl = await runtime.ready;
  const logicalUrl = typeof input === 'string' ? new URL(input) : input;
  const targetUrl = new URL(
    `${logicalUrl.pathname}${logicalUrl.search}`,
    entryUrl
  );
  const headers = new Headers(init?.headers);
  headers.set('MF-Original-URL', logicalUrl.toString());
  headers.set('MF-Disable-Pretty-Error', 'true');
  return await fetch(targetUrl, {
    ...init,
    headers,
  });
};
