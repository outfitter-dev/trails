---
'@ontrails/trails': minor
'@ontrails/warden': minor
---

`trails warden --fix --dry-run` reports the fixes it would apply without changing a source file. A fixing run now writes every patched file together, after the saved app evidence passes its check.

`trails regrade plan` and `trails regrade adjust` write the plan as one change that is undone on failure, and refuse a plan path that leaves the workspace root.

`runWarden`, `runWardenCommand` and `applySafeFixesToFiles` accept `writeSource`, which receives each patched file so a caller can stage the edits instead of having Warden write them.
