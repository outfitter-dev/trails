---
"@ontrails/core": patch
---

Avoid waiting on the clock while inspecting schema defaults. This prevents Cloudflare Workers from stalling while Trails derives schemas and preserves static defaults and runtime evaluation of default factories.
