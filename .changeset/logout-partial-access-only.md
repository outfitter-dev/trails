---
'@ontrails/permits': patch
'@ontrails/cli': patch
---

`auth.logout` reports `partial` when the issuer revoked the access token and refresh token revocation did not succeed. It reported `local_only`, beside `accessRevoked: true`. The receipt's message and the CLI's sign-out line name the refresh token as the one that was not revoked.
