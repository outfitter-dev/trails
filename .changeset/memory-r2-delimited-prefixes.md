---
'@ontrails/cloudflare': patch
---

`createMemoryR2()` keeps the trailing delimiter in `delimitedPrefixes`, as a real R2 bucket does: listing with `delimiter: '/'` returns `foo/`, not `foo`. Update tests that append the delimiter themselves.
