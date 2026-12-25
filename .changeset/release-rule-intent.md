---
'@ontrails/trails': minor
---

Breaking for projects with their own release rules: `trails release check` now reads each rule's `intent`. `release:none` satisfies a package-content or public-trail-contract rule only when every enabled error rule for that fact lists `no-release-override`. A rule that lists only `changeset` used to pass with the label and now asks for a changeset; the error says the label did not count. The default rules list both sources, so the default behaviour is unchanged.
