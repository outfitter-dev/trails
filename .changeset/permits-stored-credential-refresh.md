---
'@ontrails/permits': minor
---

Add `createStoredCredentialSource`, which reads the profile's stored credential by its exact issuer, client and audience, refreshes it through the issuer's token endpoint before it expires (single-flight, keeping an unrotated refresh token), and re-stores it. Signed out is anonymous rather than an error. A credential that has expired and cannot be refreshed returns a `PermitError` naming the app's login command.
