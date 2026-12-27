---
'@ontrails/core': minor
---

Breaking: `Result.fromFetch` maps a 503 response to `NetworkError` and a 408 response to `TimeoutError`, where both used to be `InternalError`. Both ask the caller to try again, and both are now retryable: `retry()` tries again, a detour on the class runs, and a queue consumer that returns the error has its message redelivered. Code that checks for `InternalError` or the `internal` category for these two statuses should check for the new class, or read `error.context.status`.
