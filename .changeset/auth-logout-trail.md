---
'@ontrails/permits': minor
'@ontrails/cli': minor
---

Add the CLI-only `auth.logout` factory trail (`logout` in `@ontrails/permits/login`, `authLogoutHostResource`, and `authLogoutReceiptSchema`) to discover issuer `revocation_endpoint` metadata, revoke stored tokens where advertised, clear local credentials regardless, and report whether provider revocation occurred.
