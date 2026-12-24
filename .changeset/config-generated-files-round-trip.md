---
'@ontrails/config': patch
---

Generated config files now read back as the schema defaults. TOML, YAML, and JSONC examples quote strings, arrays, records, and unusual keys correctly, and comment every line of a description. `.env.example` leaves a field with a default, or an optional field, commented out (`# PORT=3000`), so a copied file no longer replaces the default with an empty value.
