---
'@ontrails/mcp': patch
---

MCP tool and resource requests now resolve presented credentials through `reconcilePermit` from `@ontrails/permits`, the reconciliation the CLI and HTTP surfaces already call. A permit returned by `resolvePermit` now carries `admission: { kind: 'verified', by: 'resolvePermit' }`, so traces and ceilings see the same admission evidence on every surface. Other behavior is unchanged: a host-supplied permit is still trusted on the host posture, a bearer with no resolver is still refused with `no_permit_resolver` on the network posture and still ignored on the host posture, and `resolveMcpPermit` accepts an optional `graph`.
