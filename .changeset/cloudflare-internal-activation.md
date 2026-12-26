---
'@ontrails/cloudflare': patch
---

Run a trail with `visibility: 'internal'` when its schedule fires or its queue delivers a message on Cloudflare Workers. Before, the Worker skipped it without an error, although `trails.lock` recorded the trigger. If your app has such a trail and you do not want it to run, add its ID to `exclude` in `createWorkersHandler`. Webhooks are unchanged: an internal trail has no webhook route unless `include` names it.

A schedule or queue that the Worker cannot serve now fails only its own cron or queue. Before, one unsupported schedule stopped every cron, and incompatible consumers on one queue stopped every queue. `createScheduledHandler` takes a `cron` option and `createQueueHandler` a `queue` option for the same narrowing.
