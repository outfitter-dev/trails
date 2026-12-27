# @ontrails/client

## 0.10.0

### Minor Changes

- [`d0c3748`](https://github.com/outfitter-dev/trails/commit/d0c3748ac75e47dc98dc9087e365e818b72a814a): Remote CLIs can send the signed-in credential and still call public trails anonymously. The generated contract now carries `permit: 'public'` for trails the lock declares public, and `fetchTransport` calls those trails without reading the credential. Scoped and undeclared trails still receive it, and the host makes every permit decision. The transport's `credential` function now receives the call's abort signal and may return a `Result`, so `createStoredCredentialSource` from `@ontrails/permits` plugs in directly and its sign-in-again `PermitError` reaches the caller unchanged. Regenerate committed client modules to pick up the public hint; older contracts keep sending the credential on every call.
- [`2746d52`](https://github.com/outfitter-dev/trails/commit/2746d529c400c4a2c56dc4b5ed9095d3f00d5809): `@ontrails/client` no longer installs `@ontrails/topography`, `@ontrails/source` or the native `oxc-parser` in every app that calls trails. `@ontrails/topography` is now an optional peer.

  If your code imports `@ontrails/client/generate` directly, add `@ontrails/topography` to your dependencies. `trails client generate` works as before.
- [`2e81d7d`](https://github.com/outfitter-dev/trails/commit/2e81d7dd9f387f7151161cf0b55bb36cba17e8e4): Ask for a dry run on every surface. HTTP takes a `dryRun=true` query parameter and answers with an `x-trails-dry-run: true` header. MCP takes a `dryRun` argument and answers with `_meta['ontrails/dryRun']`. The library takes `{ dryRun: true }` as a second argument, which generated packages accept too. The typed client takes `{ dryRun: true }` as a call option, and remote commands show `--dry-run`. OpenAPI and MCP tool schemas list the option only on trails that write or destroy and support dry run. Asked for anywhere else, it is refused instead of ignored.

  Regenerate typed clients and library packages to use the option. The client checks the generated contract before sending, and returns an error saying the write may have happened when the server does not confirm the dry run. `fetchTransport` supports it, and `webSocketTransport` refuses it for now. `@ontrails/http/protocol` exports the parameter and header names for callers that must not load the server. `@ontrails/core` exports `trailDeclaresInputField`, which tells a surface whether the selected trail version has an input field of a given name.

  Breaking: HTTP and MCP read `dryRun` themselves. An HTTP request whose `dryRun` query parameter is not exactly `true` or `false`, or an MCP call whose `dryRun` argument is not a boolean, now fails. A trail whose own input has a `dryRun` field, on the object or any union branch, keeps it over MCP, and over HTTP when it reads input from the query. A call that selects an older version follows that version's input, on the CLI too. An MCP trailhead takes `dryRun` inside `input` and refuses it beside it.

### Patch Changes

- [`4ecd034`](https://github.com/outfitter-dev/trails/commit/4ecd034e60264d574d616b616537addab1a150aa): Client generation errors now say that a contract could not be derived from the lock, the word the rest of Trails uses.
- [`4b1f641`](https://github.com/outfitter-dev/trails/commit/4b1f6413e9813363df76fcdf1b530b4f595c06df): A trail whose output is `z.void()` or `z.undefined()` now returns `Result.ok(undefined)` through the client on both the HTTP and WebSocket transports. Before, the client reported the value-less success response as an invalid envelope. A response with no value for a trail whose output schema requires one is still a `ValidationError`.
- [`3e39999`](https://github.com/outfitter-dev/trails/commit/3e39999d4ae07f5b8c315a1c6d3afdf77626ac68): Add doc comments to the exports of the remaining packages that had none, and to `AssertionError` in `@ontrails/core`, so editors and the API reference describe them.
- [`d4e07c0`](https://github.com/outfitter-dev/trails/commit/d4e07c032d3418cd643be65db48edaee56560b63): Say what each package is for in its npm description, and name the family it belongs to.
- [`34b8862`](https://github.com/outfitter-dev/trails/commit/34b886265dc8263a0d6efb926d41383a27197a14): Format the code examples in the package READMEs the way the repository formats its source. The examples do the same thing as before.
- [`582093a`](https://github.com/outfitter-dev/trails/commit/582093a9c648a32cf3b33b160f40dc1d99f3876b): Fix README examples that did not typecheck against the published packages. `resolve({ profile, env, cwd })` and `registerConfigState()` in `@ontrails/config` now accept `undefined` for their optional fields, so `profile: process.env.TRAILS_ENV` compiles under `exactOptionalPropertyTypes`.

## 0.9.0

### Minor Changes

- [`1d61f3e`](https://github.com/outfitter-dev/trails/commit/1d61f3ec2372f64824956daf5768c0a9b68749b6): Generate a typed client from a committed app lock with `trails client generate`. Use the same contract for HTTP and WebSocket calls, compare manifests before sending, and handle typed errors and cancellation. Share request field naming and route derivation with the serving surfaces.
- [`6b99a1c`](https://github.com/outfitter-dev/trails/commit/6b99a1ca7312f1e8f836d3e472fdacbf58f2940f): Bind CLI commands to a generated client with `deriveRemoteCliCommands` from `@ontrails/client/cli` and the optional `@ontrails/cli` peer. Use locked routes, request fields and the selected transport while the server handles authorization and resources. Pass `defaultOnResult` to preserve Commander output and exit codes.

## 0.8.0

### Minor Changes

- Generate a typed client from a Trails app lock and call current trails over HTTP or WebSocket with explicit contract comparison.
