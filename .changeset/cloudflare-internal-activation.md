---
'@ontrails/cloudflare': patch
---

Run a trail with `visibility: 'internal'` when its schedule fires or its queue delivers a message on Cloudflare Workers. Before, the Worker skipped it without an error, although `trails.lock` recorded the trigger. If your app has such a trail and you do not want it to run, add its ID to `exclude` in `createWorkersHandler`. Webhooks are unchanged: an internal trail has no webhook route unless `include` names it.
