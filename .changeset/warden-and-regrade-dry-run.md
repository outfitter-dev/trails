---
'@ontrails/trails': minor
'@ontrails/warden': minor
---

`trails warden --fix --dry-run` reports the fixes it would apply without changing a source file. It lists each one with its file and line, and checks drift against the unchanged source. A fixing run now writes every patched file together, after the saved app evidence passes its check, and writes nothing if one of those files was saved while it ran.

`trails regrade plan` and `trails regrade adjust` write the plan as one change that is undone on failure, and refuse a plan path that leaves the workspace root.

`runWarden`, `runWardenCommand` and `applySafeFixesToFiles` accept `writeSource`, which receives each patched file with its original source so a caller can stage the edits instead of having Warden write them. `runWarden` and `runWardenCommand` accept `previewFixes`, which reports the fixes under `fixes.proposed` and writes nothing. `applySafeFixesToFiles` accepts `preview` for the same purpose.
