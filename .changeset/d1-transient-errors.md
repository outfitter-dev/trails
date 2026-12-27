---
'@ontrails/cloudflare': patch
'@ontrails/core': patch
---

A brief D1 failure no longer makes a Worker drop the queue message it was handling. The D1 store now rejects with a `NetworkError` for the failures that Cloudflare says to retry, such as a lost connection. The queue handler retries a message when a store or binding method throws a retryable Trails error, and the scheduled handler no longer calls `noRetry()` for one. Before, both saw only an `InternalError`. An error that a trail throws is still reported as an `InternalError`, which now has the thrown error as its `cause`. D1 may have saved a write before the failure, so make repeated writes safe.
