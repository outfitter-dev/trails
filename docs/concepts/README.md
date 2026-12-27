---
description: Index of the pages that explain how Trails works, covering its architecture, results and errors, safety model, surface accommodations and the topo store.
---

# Concepts

These pages explain the model behind Trails: what each part does, why it behaves that way and where it stops. They are for readers who have run a trail and want to know what happened, and for authors choosing between two designs.

To complete a task, use the [guides](../guides/README.md). For one term, use the [lexicon](../lexicon.md).

## Where to begin

Read [Results and Errors](results-and-errors.md) first if you are writing trails now. Read [Architecture](architecture.md) first if you want the whole picture.

## Pages

- [Architecture](architecture.md): follow a call from a surface to a trail and back, and see which package owns each part.
- [Results and Errors](results-and-errors.md): choose an error class, pass failures between trails, recover with a detour, and know what each surface shows the caller.
- [Safety Model](safety-model.md): see how intent, resources, surfaces and permits work together to prevent damage, and what you still have to write.
- [Surface Accommodations](surface-accommodations.md): decide whether a change for one surface is an alias, an input mapping, a trailhead or a different trail.
- [Topo Store](topo-store.md): understand what the local `trails.db` holds, and use pins, history and diffs to compare versions of an app.
