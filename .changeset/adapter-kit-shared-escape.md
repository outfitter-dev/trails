---
"@ontrails/adapter-kit": patch
"@ontrails/warden": patch
---

Adapter source scanning uses the shared `escapeRegExp` helper from `@ontrails/core` instead of its own copy, and a Warden rule's comments no longer cite a script that was removed. Behavior does not change.
