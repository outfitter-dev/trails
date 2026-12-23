---
'@ontrails/client': minor
---

Remote CLIs can send the signed-in credential and still call public trails anonymously. The generated contract now carries `permit: 'public'` for trails the lock declares public, and `fetchTransport` calls those trails without reading the credential. Scoped and undeclared trails still receive it, and the host makes every permit decision. The transport's `credential` function now receives the call's abort signal and may return a `Result`, so `createStoredCredentialSource` from `@ontrails/permits` plugs in directly and its sign-in-again `PermitError` reaches the caller unchanged. Regenerate committed client modules to pick up the public hint; older contracts keep sending the credential on every call.
