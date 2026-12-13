---
'@ontrails/vercel-tui': minor
---

Add the Vercel Labs `tui` renderer adapter with managed Trails lifecycle integration, terminal and agent forwarding, headless conformance, and view bindings for trail actions, palette entries, reactive reads, and OSC 7501/7577 helpers. Install `@ontrails/vercel-tui` and `@ontrails/tui` at the same published Trails version.

Ensure terminal signals await managed resource disposal, make stop idempotent across final redraws, and propagate headless input failures without unhandled rejections. Vercel `tui` 0.4.1 agent servers are documented as process-owned because their public API does not expose socket disposal.
