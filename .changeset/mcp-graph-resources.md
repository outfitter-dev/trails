---
"@ontrails/mcp": minor
"@ontrails/trails": minor
---

MCP servers can serve graph facts by address. `mcpResources.graph` now takes `{ kinds, trail, input }` and offers `trails://<kind>/<id>`, with `?view=contract` and `?include=…`, plus `trails://graph/overview`. Each read runs the trail you name, which must be one of the server's own read tools, so it has the same permit, layers and output as the tool. `resources/templates/list` advertises the kinds.

The operator server uses this for every Wayfinder kind and reads the saved `trails.lock` of the project it runs in. `trails wayfind --kind <kind> <id>` now accepts an ID with a slash, such as `@acme/db`, instead of taking it for a file path.

Breaking:

- `mcpResources.examples` and `graph: true` are gone, and so are the `trails://examples/<trailId>` resources, which were on by default. A trail's examples are in its tool's `_meta["ontrails/examples"]`. A trailhead tool now carries the examples of its member trails there too. Remove `examples` from your options. To keep addressable trail facts, name a trail that reads them.
- `trails://trail/<trailId>` on the operator server describes trails of your project instead of the operator's own trails.
- `buildMcpResources(graph, tools, config)` is now `buildMcpResources(tools, config)`, and its result has `templates`.
- `MCP_EXAMPLES_RESOURCE_PREFIX` and `MCP_TRAIL_RESOURCE_PREFIX` are gone. `MCP_GRAPH_OVERVIEW_RESOURCE_URI` is new.
