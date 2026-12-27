---
"@ontrails/mcp": minor
---

A `BlobRef` with an `audio/*` MIME type is now an MCP `audio` content item with `data` and `mimeType`. It was an embedded `resource` before. A client that read sound files from `content[].resource.blob` should read `content[].data` instead. Images and other files are unchanged.

The error for an unknown resource now carries the requested `uri` in its `data`, beside `category`, `name` and `retryable`.
