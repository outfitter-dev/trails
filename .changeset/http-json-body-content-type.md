---
'@ontrails/http': minor
---

Breaking: JSON body routes answer `415` to a request whose `Content-Type` is `text/plain`, `application/x-www-form-urlencoded` or `multipart/form-data`, and the trail does not run. These are the types an HTML form submits. Requests with `application/json`, any other type, or no `Content-Type` are read as JSON as before. `curl -d` sends `application/x-www-form-urlencoded` unless told otherwise, so add `-H 'Content-Type: application/json'`. Query routes and webhook routes are unchanged, and `@ontrails/hono` follows because it uses the same route handler.
