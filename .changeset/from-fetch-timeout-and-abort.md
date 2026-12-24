---
'@ontrails/core': patch
---

`Result.fromFetch` reports a request that ran out of time (`AbortSignal.timeout`) as `TimeoutError`, and a request aborted with any reason as `CancelledError`. Before, both came back as a retryable `NetworkError` unless the abort had no reason, so a caller's retry could repeat a request the caller had cancelled. The signal is read from `init` or from a `Request` input.
