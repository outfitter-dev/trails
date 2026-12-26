---
'@ontrails/core': minor
---

Breaking: a layer that passes on a changed context now changes it for everything below, so a composed trail or signal consumer can be refused or cancelled where it ran before. If a trail composed below such a layer needs the wider permit or the original abort signal, have the layer pass those fields on as it received them.

Before, when a layer narrowed `ctx.permit`, added an extension, or replaced `ctx.abortSignal`, the implementation saw the change, but trails run through `ctx.compose()` got the context from before the layer, and signal consumers got the original permit and abort signal back whenever the caller had passed them as execution options. Composed trails, batch branches and signal consumers now all run with the context the layer handed on. A `ctx.compose` function supplied by the caller is still left in place.
