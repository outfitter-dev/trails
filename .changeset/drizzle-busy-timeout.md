---
'@ontrails/drizzle': patch
---

SQLite connections wait up to 5 seconds for another connection to release a lock. If the lock is still held, the store reports a retryable `TimeoutError`. Before, a concurrent writer made the call fail at once with a non-retryable `InternalError`.
