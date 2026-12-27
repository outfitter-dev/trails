---
'@ontrails/cloudflare': patch
'@ontrails/core': patch
'@ontrails/observability': patch
---

Trail runs can now appear in Cloudflare's traces. Pass `tracing` from `cloudflare:workers` to `createWorkersTraceSink` from `@ontrails/observability/workers`, and register the result as the trace sink. Each trail and `ctx.trace()` call becomes a span with its name and status, and Cloudflare's own spans, such as a KV read, appear inside it.

A trace sink can now have an optional `enter(record, action)` method, for tracers whose spans must be open while the work happens. Existing sinks work as before.
