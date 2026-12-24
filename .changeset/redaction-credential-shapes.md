---
'@ontrails/core': patch
---

Public error redaction matches credentials by shape, so it removes more of them and garbles fewer messages.

- Removed now: `key=value` pairs whose key ends in a secret name in any casing style (`access_token`, `id_token`, `clientSecret`, `DB_PASSWORD`, `x-api-key`), quoted keys and values as in JSON, the user and password in a URL, and GitHub tokens. Context keys match the same way, so `accessToken`, `client_secret` and `set-cookie` are redacted while `tokenCount` is not. A custom `sensitiveKeys` entry follows the same rule: `pin` also covers `cardPin`.
- Left readable now: messages that only mention those words. `Missing scopes: secret:read, token:write`, `Missing Bearer credential` and `token: Invalid input: expected string` used to come out as `[REDACTED]` fragments. After `:` a value is removed only when it is quoted, holds a digit or symbol, or is 20 characters or longer. A Bearer value is removed when it holds a digit or is 16 characters or longer.
- `redactObject` keeps `Date`, `URL`, `RegExp` and `Error` values as readable strings or fields, renders a `Map` as entries and a `Set` as an array, and summarises binary data by size. Before, they became `{}` or an index-keyed object. A value that appears twice is copied twice; only a value that contains itself becomes `[Circular]`.

Redaction is by shape and cannot recognise every secret. A short all-letter value after `:` or `Bearer` is no longer removed, because it cannot be told apart from prose.
