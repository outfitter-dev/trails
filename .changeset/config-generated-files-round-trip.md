---
'@ontrails/config': patch
---

Generated config files keep the defaults that fields declare. TOML, YAML, and JSONC examples quote strings, arrays, records, and unusual keys correctly, comment every line of a description, and read back with the same values. `.env.example` leaves a field with a default, or an optional field, commented out (`# PORT=3000`), so a copied file no longer replaces the default with an empty value. A field without a default still gets an empty string to fill in.
