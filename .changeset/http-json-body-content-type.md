---
'@ontrails/http': minor
---

Breaking: JSON body routes answer `415` to a request whose `Content-Type` is `text/plain`, `application/x-www-form-urlencoded` or `multipart/form-data`, and to a request that sends a body with no `Content-Type`. The trail does not run. Requests with `application/json` or any other declared type are read as JSON as before, and a request with no body needs no `Content-Type`. Send `Content-Type: application/json` with every JSON body: `curl -d` sends `application/x-www-form-urlencoded` unless told otherwise, so add `-H 'Content-Type: application/json'`. Query routes and webhook routes are unchanged, and `@ontrails/hono` follows because it uses the same route handler.
