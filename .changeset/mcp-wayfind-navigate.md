---
"@ontrails/trails": minor
---

The operator MCP server now has a `trails_wayfind_navigate` tool. It runs the same trail as `trails wayfind`, so one call can pick a target or population, choose a view, name a `kind` when an ID is ambiguous, and attach `include` facts. The existing `trails_wayfind_*` tools are unchanged. Source file outlines stay on the CLI, and the tool refuses them.
