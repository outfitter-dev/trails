---
'@ontrails/core': minor
'@ontrails/warden': minor
'@ontrails/cloudflare': patch
'@ontrails/queue': patch
---

**Breaking:** Activation source IDs follow one rule. The ID of a `schedule()`, `webhook()` or `queue()` source starts with its kind, such as `schedule.billing.reconcile`. A `signal()` ID names the event, such as `payment.settled`, and cannot start with `signal.`.

A literal ID that breaks the rule no longer compiles. The new Warden rule `activation-source-id-grammar` reports the same mistake in an ID the compiler cannot see, such as a computed one. Its message gives the new name.

To upgrade, add the kind to the front of each schedule, webhook and queue ID, then run `trails compile` to refresh `trails.lock`. If a queue source has no `queue` setting, its ID is also the name of the queue it reads, so set `queue` to the old name to keep reading the same one. The `ActivationSourceId` type is exported for code that builds sources.
