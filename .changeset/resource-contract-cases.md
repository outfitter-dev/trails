---
'@ontrails/testing': minor
---

Add `createResourceContractCases`, which turns a list of method calls and expected outcomes into tests that run unchanged against a resource's mock and its real instance. Use it to show that an app's own mock behaves like the resource it stands in for. Cases run against the mock unless you pass `createSubject`.
