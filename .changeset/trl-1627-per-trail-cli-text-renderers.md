---
"@ontrails/cli": minor
"@ontrails/commander": minor
---

Support per-trail human-readable CLI `text` renderers keyed by canonical trail ID (`trail.id`) through `textRenderers` on `CreateProgramOptions` / `DeriveCliCommandsOptions`, `defaultOnResult(ctx, options)`, `createOnResult(options)`, and the typed `textRenderer(trail, fn)` helper, while bypassing custom text renderers under `--json`, `--jsonl`, `--all --jsonl` streaming, and `<TOPO>_JSON`/`<TOPO>_JSONL` and preserving existing default formatting for trails without a registered renderer.
