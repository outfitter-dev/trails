---
'@ontrails/cli': minor
'@ontrails/commander': minor
'@ontrails/core': minor
'@ontrails/trails': patch
---

Opt into interactive required-field prompts with `resolveInputWithClack` from `@ontrails/cli/clack` and the optional `@clack/prompts` peer. Mark string fields as write-only to mask terminal entry. The Trails CLI now uses the shared resolver.

With a resolver configured, `--no-input` disables prompts independently of `--input`. Supply any schema field named `noInput` through structured input. Missing values in non-interactive or machine-output modes produce a validation error.
