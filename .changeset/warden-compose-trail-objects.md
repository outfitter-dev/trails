---
'@ontrails/warden': minor
---

Breaking: Warden now checks `ctx.compose(trailObject, input)` against `composes`, as it does for string IDs. A trail that composes a trail object without declaring any `composes`, or while declaring only other trails, gets a `composes-declarations` error, so a project that passes today can fail. To fix one, add the trail to `composes`.
