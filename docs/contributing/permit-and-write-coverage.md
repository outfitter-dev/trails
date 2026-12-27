# Permit and Write Coverage

A trail makes the same permit decision, gives the same answer and writes the same things whether it is called through the CLI, HTTP or MCP. One suite in `packages/testing` checks that. Read this page when you change who may run a trail, what a call writes, or how a dry run behaves, or when a check named here fails.

## What runs

[`dry-run-parity.test.ts`](../../packages/testing/src/__tests__/dry-run-parity.test.ts) holds a table of cases. Each case names a trail in a [small message app](../../packages/testing/src/__tests__/fixtures/dry-run-parity-app.ts) and states the answer and the recorded writes, once for a live call and once for a dry run. Every case runs through the CLI and MCP stdio as separate processes, and through the HTTP and MCP request handlers. It runs with `bun run test`, so CI runs it on every pull request.

Two checks keep the table complete:

- `bun run typecheck` fails when a trail field, an intent, a surface or a reason to refuse a dry run is missing from [`permit-write-contract.test-d.ts`](../../packages/testing/src/permit-write-contract.test-d.ts). That file says, for each one, which behaviors the app has to show or why it needs none.
- The suite fails when no trail in the app shows a behavior named there, when a trail or an older version has no case that writes, or when one that needs scopes has no case without a credential.

## Add a case

1. If you added a field, an intent, a surface or a reason to refuse a dry run, add it to `permit-write-contract.test-d.ts`. Name the behavior and how to recognize a trail that shows it, or write down why it changes neither permits nor writes.
2. If no trail in the app shows the behavior, add one to the message app. Have it post to the outbox, so that its writes are recorded.
3. Add the cases to the table. State what the contract requires, not what a surface happens to return.
4. Run the suite from the repository root:

   ```bash
   bun test packages/testing/src/__tests__/dry-run-parity.test.ts
   ```

## Add a protocol exception

Sometimes a protocol rules out the answer the others give. For example, a command that cannot do a dry run has no `--dry-run` flag, so the CLI refuses the call before it can look at the permit. Record that under `exceptions` on the case, with the surface, the answer it does give and a `reason`. The suite then holds that surface to the exception. If the reason is not about the protocol, the difference is a bug.

## What it cannot tell

The checks see the shape of a contract, not what it means. They do not notice when an existing field starts to behave differently, when two behaviors matter only together, or when a reason written in `permit-write-contract.test-d.ts` is no longer true. When you review a change to permits, dry run, composition, signals, detours or versions, ask which case would have failed without it. If none would, add one.

The suite does not cover JSON-RPC, the library surface or terminal UIs.
