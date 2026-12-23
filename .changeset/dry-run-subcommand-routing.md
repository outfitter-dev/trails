---
'@ontrails/commander': patch
---

Refuse `--dry-run` on a subcommand whose trail does not support it when the parent command does. Before, `trails create versions --dry-run` ran a dry run of `create` for an app named `versions`.
