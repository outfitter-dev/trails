---
'@ontrails/pino': patch
---

A flush through `createPinoSink` now always finishes. With one of Pino's worker transports, the stream could be garbage collected while `sink.flush()` was waiting for it, and the flush then never resolved.
