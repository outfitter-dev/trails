---
'@ontrails/cli': minor
---

Offer `--dry-run` only on commands whose trail supports dry run, in its current version or one `--trail-version` can select. Before, every write and destroy command had the flag, including commands that ignored it and wrote anyway. A successful dry run now writes a short notice to stderr in text mode.
