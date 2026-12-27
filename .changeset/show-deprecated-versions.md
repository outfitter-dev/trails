---
'@ontrails/core': minor
'@ontrails/http': minor
'@ontrails/mcp': minor
---

Show callers which trail versions exist and which are deprecated. The `trailVersion` field in MCP tool schemas, HTTP routes and OpenAPI now names the live versions, marks the current one, and says what replaces a deprecated one. OpenAPI also describes the `X-Trail-Version` header.

A call that selects a deprecated version still runs, and now says so. HTTP answers with `x-trails-deprecated: version=1, successor=3`. MCP adds `_meta['ontrails/deprecation']` with the version and the guidance the trail records. `HTTP_DEPRECATED_HEADER` and `MCP_TOOL_DEPRECATION_META_KEY` hold the names.
