---
"@ontrails/permits": minor
"@ontrails/cli": minor
---

Add the CLI-only `auth.status` factory trail to `authLogin` along with `inspectAuthStatus`, `createAuthStatusHost`, `authStatusHostResource`, and `authStatusOutputSchema` to report the active credential source (`login`, `environment`, `flag`, or `workload`), safe metadata without printing tokens, and the active credentials store (including 0600 file fallback and cleanup diagnostics). Wire `auth.status-host` and default CLI `--token` resolution for `authLogin` trails in `@ontrails/cli`.
