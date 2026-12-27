# @ontrails/queue

## 0.10.0

### Patch Changes

- [`4a80e53`](https://github.com/outfitter-dev/trails/commit/4a80e5382ca2620b660e56608dd81f1f9a95513c): **Breaking:** Activation source IDs follow one rule. The ID of a `schedule()`, `webhook()` or `queue()` source starts with its kind, such as `schedule.billing.reconcile`. A `signal()` ID names the event, such as `payment.settled`, and cannot start with `signal.`.

  A literal ID that breaks the rule no longer compiles. The new Warden rule `activation-source-id-grammar` reports the same mistake in an ID the compiler cannot see, such as a computed one. Its message gives the new name.

  To upgrade, add the kind to the front of each schedule, webhook and queue ID, then run `trails compile` to refresh `trails.lock`. If a queue source has no `queue` setting, its ID is also the name of the queue it reads, so set `queue` to the old name to keep reading the same one. The `ActivationSourceId` type is exported for code that builds sources.
- [`84ab2b2`](https://github.com/outfitter-dev/trails/commit/84ab2b2808addab2d312d792a12add7c40fedbd2): Correct the package READMEs against the code: examples that no longer compiled, commands missing their required permit, and stale lists of options, exports and dependencies. New apps from `trails create` now name RPC as a surface that ships, and show the full `trails add trail` command instead of a script that only printed help.
- [`d4e07c0`](https://github.com/outfitter-dev/trails/commit/d4e07c032d3418cd643be65db48edaee56560b63): Say what each package is for in its npm description, and name the family it belongs to.
- [`d9964b4`](https://github.com/outfitter-dev/trails/commit/d9964b471bc27222ef78df8ebe6492da7e7990e0): Fix a type error when a trail declares a `kv()`, `blob()` or `queueProducer()` resource in `resources: [...]`. `KvResource`, `BlobResource` and `QueueProducerResource` are now type aliases, so TypeScript accepts them wherever a resource is expected.

## 0.9.0

No changes in this release.

## 0.8.0

No changes in this release.

## 0.7.0

No changes in this release.

## 0.6.0

No changes in this release.

## 0.5.0

No changes in this release.

## 0.4.1

No changes in this release.

## 0.4.0

No changes in this release.

## 0.3.0

### Minor Changes

- [`2c17f6d`](https://github.com/outfitter-dev/trails/commit/2c17f6dc73bbcd014e192926c4652d61f3a7dd7b): Add provider-neutral queue producer resources, strict portable JSON submission schemas, isolated recorder mocks, and shared binding conformance cases. Preserve core queue consumer activation and target-locked provider capabilities.
