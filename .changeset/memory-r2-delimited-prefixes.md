---
'@ontrails/cloudflare': minor
---

Breaking: `createMemoryR2()` keeps the trailing delimiter in `delimitedPrefixes`, as a real R2 bucket does: listing with `delimiter: '/'` returns `foo/`, not `foo`. Update tests that expect the prefix without the delimiter or append it themselves.
