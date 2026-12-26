---
'@ontrails/core': minor
---

Breaking: public error redaction matches more key names and copies more value kinds, so redacted output can differ from before. A custom `sensitiveKeys` entry now also covers keys that end with it as whole words (`pin` covers `cardPin`, `key` covers `cacheKey`); rename the entry or pass a narrower list if that hides a field you need. `redactObject` returns a `Date`, `URL` or `RegExp` as a string, a `Map` as entries, a `Set` as an array and binary data as a size summary where it used to return `{}` or an index-keyed object; read the new shape, or convert the value before you pass it in.

- Removed now: `key=value` and `key: value` pairs whose key ends in a secret name in any casing style (`access_token`, `id_token`, `clientSecret`, `DB_PASSWORD`, `x-api-key`, `SECRET_KEY`), quoted keys and values as in JSON, the user and password in a URL, GitHub tokens and PEM private keys. Context keys match the same way, so `accessToken`, `client_secret` and `set-cookie` are redacted while `tokenCount` is not.
- Left readable now: three kinds of message that used to come out as `[REDACTED]` fragments. A lower case name in a list that starts with the word `scope` or `scopes` (`Missing scopes: secret:read, token:write`), the start of a validation message for a field with a secret name (`token: Invalid input: expected string`), and `Bearer` or `Basic` followed by a noun such as `credential`, `request` or `authentication` (`Missing Bearer credential`). Every other value beside a secret name, `Bearer` or `Basic` is removed as before.
- A value that appears twice in the object is copied twice; only a value that contains itself becomes `[Circular]`. An `Error` is still copied by its own fields, without its message.

Redaction is by shape and cannot recognise every secret. A value written like a scope name inside a list of scopes is left in place, so keep credentials out of the error messages and context you author.
