# @ontrails/kv

## 0.10.0

### Minor Changes

- [`d651f7d`](https://github.com/outfitter-dev/trails/commit/d651f7dce91549386e829abdc109c5781e683863): A paginated list from `createCloudflareKvBinding` or `createCloudflareBlobBinding` can continue on another Worker instance. Pass the binding's name, as in `createCloudflareKvBinding(env['FLAGS'], { binding: 'FLAGS' })`. Without a name, a cursor still works only on the client that issued it, and the error now says how to fix that.

  The KV conformance cases accept keys in any order and short or empty pages. A fixture can supply `reopen` to check that cursors outlive the client that issued them.

### Patch Changes

- [`84ab2b2`](https://github.com/outfitter-dev/trails/commit/84ab2b2808addab2d312d792a12add7c40fedbd2): Correct the package READMEs against the code: examples that no longer compiled, commands missing their required permit, and stale lists of options, exports and dependencies. New apps from `trails create` now name RPC as a surface that ships, and show the full `trails add trail` command instead of a script that only printed help.
- [`d4e07c0`](https://github.com/outfitter-dev/trails/commit/d4e07c032d3418cd643be65db48edaee56560b63): Say what each package is for in its npm description, and name the family it belongs to.
- [`d9964b4`](https://github.com/outfitter-dev/trails/commit/d9964b471bc27222ef78df8ebe6492da7e7990e0): Fix a type error when a trail declares a `kv()`, `blob()` or `queueProducer()` resource in `resources: [...]`. `KvResource`, `BlobResource` and `QueueProducerResource` are now type aliases, so TypeScript accepts them wherever a resource is expected.
- [`34b8862`](https://github.com/outfitter-dev/trails/commit/34b886265dc8263a0d6efb926d41383a27197a14): Format the code examples in the package READMEs the way the repository formats its source. The examples do the same thing as before.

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

- [`2c17f6d`](https://github.com/outfitter-dev/trails/commit/2c17f6dc73bbcd014e192926c4652d61f3a7dd7b): Add provider-neutral KV resource declarations, canonical option/page schemas, an isolated memory mock, and shared binding conformance cases. Provider rebinding and profile selection remain separate work.

### Patch Changes

- [`ef1701b`](https://github.com/outfitter-dev/trails/commit/ef1701bf8ab186faad64f40b220d23e129740e3b): Add Cloudflare KV, R2 blob and Queue producer bindings for the portable role contracts through ordinary Worker resource overrides. Reuse the neutral public schemas, enforce client/prefix cursor scope, preserve native size/MIME, require an explicit bounded stream-write budget, and validate/snapshot complete JSON batches before native I/O. Preserve typed failures and map unknown native-operation failures to the existing retryable NetworkError boundary without automatic retries. Native resource APIs retain their behavior. Add runtime role peers and migration/deployment-binding guidance; durable target-locked/deploy facts remain separate work.

  The shared `createKvContractCases` suite gains a cursor-scope case: a valid list cursor used with another prefix or against another binding is refused, and the same binding and prefix continue from it.
