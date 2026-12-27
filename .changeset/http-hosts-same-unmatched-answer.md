---
'@ontrails/http': minor
'@ontrails/hono': minor
---

Every HTTP host now answers a request that matches no route in the same way. An unknown path gets a 404 and a wrong method gets a 405 with an `Allow` header, both with the JSON error envelope.

Breaking: the Hono adapter used to answer both with a plain-text `404 Not Found`, and `createFetchHandler`, which Cloudflare Workers uses, answered a wrong method with a 404. A client that relies on a 404 for a wrong method should accept a 405. A Hono app that sets its own `notFound` handler keeps it.

`@ontrails/http` exports `createUnmatchedHandler` for other hosts, and the shared adapter conformance cases check both answers. An adapter that runs those cases has to give these answers to pass.
