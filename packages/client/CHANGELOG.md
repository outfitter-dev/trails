# @ontrails/client

## 0.10.0

No changes in this release.

## 0.9.0

### Minor Changes

- [`1d61f3e`](https://github.com/outfitter-dev/trails/commit/1d61f3ec2372f64824956daf5768c0a9b68749b6): Generate a typed client from a committed app lock with `trails client generate`. Use the same contract for HTTP and WebSocket calls, compare manifests before sending, and handle typed errors and cancellation. Share request field naming and route derivation with the serving surfaces.
- [`6b99a1c`](https://github.com/outfitter-dev/trails/commit/6b99a1ca7312f1e8f836d3e472fdacbf58f2940f): Bind CLI commands to a generated client with `deriveRemoteCliCommands` from `@ontrails/client/cli` and the optional `@ontrails/cli` peer. Use locked routes, request fields and the selected transport while the server handles authorization and resources. Pass `defaultOnResult` to preserve Commander output and exit codes.

## 0.8.0

### Minor Changes

- Generate a typed client from a Trails app lock and call current trails over HTTP or WebSocket with explicit contract comparison.
