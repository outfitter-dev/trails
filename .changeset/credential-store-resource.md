---
"@ontrails/permits": minor
---

Add a CLI credentials resource with Bun keychain storage, an isolated test mock, and an atomic private-file fallback for positively unavailable keychain services. Isolate entries by issuer, client and audience, redact storage failures, and expose config-selected adapter ownership through `@ontrails/permits/credentials`.
