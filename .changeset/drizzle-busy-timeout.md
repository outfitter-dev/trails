---
'@ontrails/drizzle': minor
---

Breaking: a SQLite connection waits up to 5 seconds for another connection to release a lock, then reports a retryable `TimeoutError`. Before, a concurrent writer made the call fail at once with a non-retryable `InternalError`. If you catch `InternalError` to handle a locked database, catch `TimeoutError` instead. The wait blocks the process, because SQLite calls are synchronous.
