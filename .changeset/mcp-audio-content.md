---
"@ontrails/mcp": minor
---

A `BlobRef` with an `audio/*` MIME type is now an MCP `audio` content item with `data` and `mimeType`. It was an embedded `resource` before. A client that read sound files from `content[].resource.blob` should read `content[].data` instead. A client on protocol version `2024-11-05`, which has no audio content, still gets the embedded `resource`. Images and other files are unchanged.

The error for an unknown resource now carries the requested `uri` in its `data`, beside `category`, `name` and `retryable`.
