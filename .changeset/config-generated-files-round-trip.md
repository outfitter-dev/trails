---
'@ontrails/config': patch
---

Generated config files keep the defaults that fields declare, also under wrappers such as `.optional()` or `.readonly()`, before a transform, or on an object around the field. The generated JSON Schema no longer lists such a field as required. TOML, YAML, and JSONC examples quote strings, arrays, records, and unusual keys correctly, comment every line of a description, and read back with the same values. An object whose default holds a secret is commented out as a whole, or left out of JSON, instead of being listed with blank fields that replace the default. `.env.example` leaves a field that may stay unset, because it or an object around it has a default or is optional, commented out (`# PORT=3000`), so a copied file no longer replaces the default with an empty value. A field without a default still gets an empty string to fill in. A field stays required when a later stage of its pipe rejects an unset value.
