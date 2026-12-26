---
'@ontrails/rpc': minor
---

Breaking: a connection's permit is good until its `expiresAt`. The first frame after that which asks for anything but `trails.cancel` starts no trail: its requests answer an `AuthError` (`data.category: 'auth'`), its notifications are dropped, and the socket closes with 1008. A long-lived client whose credential expires should reconnect with a current one. `run` and `handle` return the close as an effect, so a custom host must apply effects. A permit with no `expiresAt` lasts as long as the connection, as before.
