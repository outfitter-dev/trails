# @ontrails/blob

## 0.10.0

### Patch Changes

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

- [`2c17f6d`](https://github.com/outfitter-dev/trails/commit/2c17f6dc73bbcd014e192926c4652d61f3a7dd7b): Add provider-neutral blob resources with isolated memory mocks, canonical metadata and pagination schemas, and shared binding conformance cases. Reuse core BlobRef for independent reads and byte or stream writes.
