# @ontrails/config

Schema-derived configuration for Trails.

The root package owns the runtime-agnostic config declaration and resolution engine. Schemas define the contract, and `configResource` exposes resolved values to trail execution.

## The core pattern

### 1. Define the config schema

```typescript
import { defineConfig, env, secret } from '@ontrails/config';
import { z } from 'zod';

export const config = defineConfig({
  schema: z.object({
    port: z.number().default(3000),
    host: z.string().default('localhost'),
    database: z.object({
      url: env(secret(z.string()), 'DATABASE_URL'),
    }),
    debug: z.boolean().default(false),
  }),
  base: {
    host: 'example.com',
  },
  profiles: {
    production: {
      debug: false,
      host: 'prod.example.com',
      port: 443,
    },
    test: {
      debug: true,
      port: 0,
    },
  },
});
```

### 2. Resolve the config at bootstrap

```typescript
import { registerConfigState } from '@ontrails/config';

const result = await config.resolve({
  cwd: process.cwd(),
  profile: process.env.TRAILS_ENV,
});

if (!result.isOk()) {
  throw result.error;
}

registerConfigState({
  resolved: result.unwrap(),
  schema: config.schema,
  base: config.base,
  env: process.env,
});
```

### 3. Access resolved config in trails

```typescript
import { configResource } from '@ontrails/config';

export const getStatus = trail('status.get', {
  input: z.object({}),
  resources: [configResource],
  implementation: (_input, ctx) => {
    const state = configResource.from(ctx);
    return Result.ok({
      port: state.resolved.port,
      debug: state.resolved.debug,
    });
  },
});
```

## Resolution stack

Config resolves through a deterministic priority order:

```text
defaults (schema) → base → profile → local → env → explicit flags
```

Each supplied layer overrides the previous. Explicit invocation flags win when a caller supplies them; otherwise environment variables win. `@ontrails/config` does not derive CLI flags automatically. The order is fixed: an app chooses which layers and file formats it uses, not which layer wins.

To see where each value came from, pass the same layers and the resolved config to `deriveConfigProvenance()`, or to `explain()` on an `appConfig()`:

```typescript
import { deriveConfig, deriveConfigProvenance, env } from '@ontrails/config';
import { z } from 'zod';

const schema = z.object({
  host: env(z.string(), 'HOST').default('localhost'),
  port: z.number().default(3000),
  region: z.string().default('us'),
});
const layers = {
  base: { host: 'internal', port: 8080 },
  env: { HOST: 'example.com' },
};

const resolved = deriveConfig({ ...layers, schema }).unwrap();
const entries = deriveConfigProvenance({ ...layers, resolved, schema });
// host: env, port: base, region: default
```

Each entry names the highest layer that set the field. In `deriveConfigProvenance()`, `profile` holds the values of the selected profile and `local` holds the local overrides.

`appConfig()` discovers `*.config.toml`, `*.config.json`, `*.config.jsonc`, and `*.config.yaml` by default, plus dotfile equivalents when `dotfile: true`.

Use a data file when it only holds values, such as settings that a person or another tool edits. Use a TypeScript config with `defineConfig()` when the file has to define the schema, hold profiles, or compute a value. A TypeScript config is code that runs when it loads, so do not use one for settings from a source you do not trust.

## Private user config

Use `resolveUserConfig()` for app settings that belong to the current user rather than a project. It reads `$XDG_CONFIG_HOME/<app>/config.json`, falling back to `~/.config/<app>/config.json`, and applies `flags > environment bindings > user config > defaults` before validating with the schema:

```typescript
import { env, resolveUserConfig, writeUserConfig } from '@ontrails/config';
import { z } from 'zod';

const schema = z.object({
  endpoint: env(z.string(), 'MYAPP_ENDPOINT').default('https://example.com'),
});

const resolved = await resolveUserConfig('myapp', schema, {
  flags: { endpoint: process.argv[2] },
});

await writeUserConfig('myapp', { endpoint: resolved.unwrap().endpoint });
```

The configured config-home anchor may be a symlink, as is common with dotfile managers. Below that trusted boundary, reads and writes reject symlinked app paths and non-regular `config.json` targets. Values must serialize to a JSON object; writes create missing directories with `0700` permissions without changing permissions on existing user directories, then atomically replace `config.json` with a `0600` file. Both APIs return specific Trails errors: invalid content is a validation failure, access denial is a permission failure, and other I/O is an internal failure. Wrapped failures carry the config path and native cause without echoing config contents in the public message or context. This API stores ordinary private app settings; OAuth credentials and keychain integration belong to the credentials resource, not user config.

## Trails project roots

`@ontrails/config` owns the shared project-root convention helpers used by framework tools. `resolveTrailsProjectRoot()` honors an explicit root first, then walks upward from a start directory looking for committed project markers:

- `trails.config.ts`, `.mts`, `.js`, `.mjs`, `.json`, `.jsonc`,
  `.yaml`, or `.toml`
- `trails.lock`
- source-shaped projects with `src/trails/` or `trails/` when no committed marker exists above them

A nested `trails/` directory inside another project's `src/` does not take over source-only root discovery unless its parent has its own `package.json`, `src/app.ts`, or `.git` marker. Use an explicit root for a nested project without one of those markers.

`trails.config.local.*` is a per-developer override and does not mark a project root by itself. A bare `.trails/` directory also does not mark a root; it is the committed-control home for project-local sections after a project root is known.

## Workspace app identity

A workspace root names its lock-owning Trails apps in the static `workspace.apps` section. App IDs are the authored identity, roots are project-relative, and an `entry` override is app-root-relative. Omit `entry` when the app uses the shared `src/app.ts` convention:

```typescript
import { defineConfig } from '@ontrails/config';
import { z } from 'zod';

export default defineConfig({
  schema: z.object({}),
  workspace: {
    apps: {
      demo: { root: 'apps/demo' },
      junction: { root: 'examples/junction' },
      custom: { root: 'apps/custom', entry: 'src/custom-app.ts' },
    },
  },
});
```

A workspace-only root may use a direct object without inventing a deployment schema:

```typescript
export default {
  workspace: {
    apps: {
      demo: { root: 'apps/demo' },
    },
  },
};
```

`readTrailsProjectIdentity()` reads only this literal project-identity subset. TypeScript modules are parsed without being imported or evaluated; type-only wrappers such as `as const` and `satisfies` are transparent, while unrelated deployment properties remain free to use the normal resolved-config patterns before the explicit `workspace` declaration. JSON, JSONC, YAML, and TOML configs converge through the same validator. Dynamic app declarations, duplicate identity keys, escaping paths, normalized root collisions, potential overrides after `workspace`, and nested workspace declarations fail with typed `ValidationError` diagnostics.

Workspace identity inspection is a build-time API under `@ontrails/config/workspace` so importing the runtime root never bundles `@ontrails/source` or `oxc-parser`. Consumers of this subpath must install the optional `@ontrails/source` peer; consumers that only use runtime config do not need it. Workspace identity types remain available from the root as type-only exports.

The package has no import side effects, so a bundler drops what an app does not use. An app module that uses `env` and `secret` bundles for a Worker without Node modules. The helpers that read config files still need Bun.

Callers must supply their collection boundary; Config does not infer a working-tree boundary. Pass `startDir` as well when discovery starts below that root. Discovery walks past app-local locks and ordinary nested app configs, inventories workspace declarations throughout the collection, and never crosses the supplied boundary or a nested repository edge:

```typescript
import { readTrailsProjectIdentity } from '@ontrails/config/workspace';

const workspaceRoot = '/path/to/workspace';
const identity = await readTrailsProjectIdentity({
  boundaryDir: workspaceRoot,
  startDir: process.cwd(),
});
```

Each resolved app preserves the app-relative `entry` and derives its project-relative `modulePath`, absolute `rootDir` and `entryPath`, and whether the entry came from convention or an explicit override. Only authored IDs, roots, and optional entry overrides are project identity; absolute paths are live convenience values.

`findNestedTrailsProjectRoot({ apps, startDir })` answers whether a directory inside a configured app belongs to a standalone project nested there. Such a project has its own `package.json` that depends on `@ontrails/core`, with `src/app.ts` or `trails.lock` beside it. `trails` and `warden` act on it when they run from its directory.

## Extensions

### `env()`

Bind a schema field to an environment variable:

```typescript
import { env } from '@ontrails/config';

const schema = z.object({
  database: env(z.string(), 'DATABASE_URL'),
  port: env(z.number(), 'PORT').default(3000),
});
```

Environment variables are coerced to the schema type. A blank value counts as unset for number and boolean fields; a string field keeps an empty string. Apply `env()` before `.default()` so metadata lives on the inner type.

### `secret()`

Mark a schema field as sensitive:

```typescript
import { env, secret } from '@ontrails/config';

const schema = z.object({
  apiKey: secret(z.string()),
  password: secret(env(z.string(), 'DB_PASSWORD')),
});
```

`deriveConfigProvenance()`, `appConfig().explain()` and the `config.check` trail redact secret fields. `checkConfig()`, `appConfig().check()` and `state.resolved` hold the real values, and Trails does not redact log records, so do not log them.

Marking an object `secret()` covers every field in it. Apply `secret()` before `.default()` or `.optional()`, but after `.strict()`, `.loose()`, `.catchall()`, `.extend()`, `.partial()`, or `.pick()`, because those return a new schema without the mark: `secret(z.object({ ... }).strict())`. An array, record, tuple, or union that holds a secret is reported as one value, so it is redacted whole. Generated example files, `.env.example`, JSON Schema, and field descriptions never show the default of a secret field.

### `deprecated()`

Mark a field as deprecated with migration guidance:

```typescript
import { deprecated } from '@ontrails/config';

const schema = z.object({
  oldField: deprecated(z.string(), 'Use newField instead'),
  newField: z.string(),
});
```

## Declared secret-field metadata

`deriveConfigSecretFields()` derives only field paths, authored environment names, sensitivity, local requiredness, and ancestor wrapper facts. Supply non-secret discriminant literals explicitly when selecting a resource config branch:

```typescript
import { deriveConfigSecretFields, env, secret } from '@ontrails/config';
import { z } from 'zod';

const authSchema = z
  .discriminatedUnion('adapter', [
    z.object({ adapter: z.literal('none') }),
    z.object({
      adapter: z.literal('key'),
      pepper: secret(env(z.string(), 'API_KEY_PEPPER')),
    }),
  ])
  .default({ adapter: 'none' });

const derivation = deriveConfigSecretFields(authSchema, {
  discriminants: { adapter: 'key' },
});
```

A complete derivation describes declared metadata for the selected supported shape. It does not validate config values: even a matching discriminator literal may be rejected by a refinement during parsing. It does not prove that every effective profile secret is provisioned. Profile and binding selection remain the caller's responsibility.

Pass only trusted, application-owned Zod schemas and ordinary inputs, with no Proxies anywhere in the inspected schema, metadata, or options graph. This helper is not a sandbox or a Proxy detector: reflection can invoke Proxy traps, and inputs outside the contract need not return typed incompleteness. Do not derive metadata from arbitrary schema objects whose provenance you cannot establish.

- `required` describes the field's own declaration: optional/defaulted fields are
  false; nullable alone remains true.
- `ancestors` records optional/defaulted/nullable wrappers, with an empty path for
  root wrappers. These facts are not an executable presence formula: wrapper
  order, default contents, and refinements can affect runtime applicability.
- A secret field without `env` remains sensitive but declares no environment
  name. An environment binding without explicit `secret: true` is not included.
  For consistent discovery across Config APIs, put both annotations on the same
  schema, for example `secret(env(z.string(), 'TOKEN'))`. This helper combines
  annotations across supported wrappers; Config's general metadata collector
  uses the first annotated wrapper instead.
- Missing/invalid union selections and unsupported shapes return
  `complete: false` with a path and typed reason. Ordinary unions, transforms
  (including Zod overwrite checks), coercions, accessor-backed object fields,
  selections or metadata, recursive objects, and structured or annotated array
  elements are incomplete.
  Only known value-preserving checks are supported, such as numeric bounds,
  length checks, email, UUID, and regex. Plain `.refine()` on an unwrapped
  scalar is supported without running the callback. A format that normalizes
  input (including URL), an opaque payload-level check, or a refinement on a
  container returns incomplete. Supported wrappers never substitute defaults
  for an explicit selector.
  A `__proto__` selector or path segment is incomplete because Zod drops that
  key from parsed objects.
  Length checks are qualified with the same loaded Zod 4.6.7 build as Config.
  They return incomplete when Config cannot identify the built-in guard, including
  with exact Zod 4.3.5 or when ESM Config receives checks from CommonJS Zod.
  Metadata-free scalar-element arrays are inspectable leaves.
- Discriminated unions need object branches (which may be readonly) with
  non-secret, unwrapped literal tags. Tag values must be distinct across
  branches; only the selected branch's other fields and annotations are
  inspected. Ordinary option arrays with unsupported structure and annotations
  that declare `secret` or `env` on both the union and its selected branch are
  incomplete.
- Every present non-undefined catchall is incomplete at its containing object,
  including strict and loose objects and annotated `unknown`/`never` schemas.
  Plain objects and `.strip()` with no catchall remain supported. The helper
  does not infer arbitrary-key secret paths or evaluate catchall accessors.

For inputs within this contract, the derivation does not evaluate defaults, getters, refinements, transforms, or resource factories. It returns no defaults, examples, descriptions, schema objects, discriminant values, credential values, or value hashes. Use the existing `secret(env(...))` annotations; no separate secret-name list is authored.

Object inspection requires the installed Zod version's public `util.rawShape` capability. Complete object derivation is qualified on Zod 4.6.7; exact Zod 4.3.5 remains supported by the package and returns `complete: false` with `unsupported-schema` for object inspection. The capability is checked at runtime; its introduction version and intermediate-version behavior are not established here. No shape getter is evaluated as a fallback, even if a caller previously accessed the schema. Consumers must treat incomplete metadata as a blocked derivation, never as an empty list of required secrets.

## The resource

The config resource manages resolved config lifecycle:

```typescript
import { configResource } from '@ontrails/config';

export const myTrail = trail('my.trail', {
  input: z.object({}),
  resources: [configResource],
  implementation: (_input, ctx) => {
    const state = configResource.from(ctx);
    return Result.ok(state.resolved);
  },
});
```

## Trail definitions

### `config.check`

Validate config values against the schema. Returns a config report with field-level status (valid, missing, invalid, deprecated, default) and the checked field values when available.

### `config.describe`

Describe all fields in the schema — paths, types, descriptions, requiredness, env bindings, secret markers, deprecation messages. Use `deriveConfigFields()` when you also need defaults and constraints.

### `config.init`

Generate example config files in TOML, JSON, JSONC, or YAML. Optionally writes `.env.example` and `.schema.json`. A field with a default is written with it, and so is a field that the default of the object around it sets. Any other field gets an empty string to fill in, which may not fit its type. The default of an object that holds a secret is not written. A secret field that has a default is commented out, or left out of JSON, so its default still applies. In `.env.example`, a field that may stay unset, because it or an object around it has a default or is optional, is commented out (`# PORT=3000`); uncomment it to override the default.

Resolved deployment provenance remains available as the `deriveConfigProvenance()` library primitive. The Trails operator's `trails config explain` command has a narrower project-substrate contract: it explains source-static app identity and selection without treating `workspace.apps` as runtime config.

## Testing

Trails that depend on `configResource` auto-resolve with a mock when registered in the topo:

```typescript
import { testAll } from '@ontrails/testing';

testAll(graph);
// configResource.mock() is called automatically
```

For explicit test setup:

```typescript
import { registerConfigState, clearConfigState } from '@ontrails/config';

afterEach(() => clearConfigState());

test('config trail', async () => {
  registerConfigState({
    resolved: { port: 3000 },
    schema: z.object({ port: z.number() }),
  });
  // ...
});
```

## Installation

These installation examples target Trails `0.9.0` on the normal npm release line.

```bash
bun add --exact @ontrails/config@0.9.0 @ontrails/core@0.9.0 zod
```
