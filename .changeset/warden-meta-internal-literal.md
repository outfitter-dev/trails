---
'@ontrails/warden': minor
---

Breaking: `dead-internal-trail` and `dead-public-trail` now read `meta: { internal: true }`. A trail marked internal that way and never composed or activated gets the `dead-internal-trail` warning, which it did not get before. An exported trail marked internal that way no longer gets the `dead-public-trail` warning. To clear a new warning, compose the trail, activate it with `on:`, or remove it.
