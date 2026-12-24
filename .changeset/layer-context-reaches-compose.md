---
'@ontrails/core': patch
---

A layer that passes on a changed context now changes it for everything below. When a layer narrowed `ctx.permit`, added an extension, or replaced `ctx.abortSignal`, the implementation saw the change, but trails run through `ctx.compose()` got the context from before the layer, and signal consumers got the original permit and abort signal back whenever the caller had passed them as execution options. Composed trails, batch branches and signal consumers now all run with the context the layer handed on. A `ctx.compose` function supplied by the caller is still left in place.
