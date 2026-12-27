---
'@ontrails/store': patch
'@ontrails/trails': patch
---

Remove temporary directories that were left behind. The JSON file store's mock now deletes its directory when seeding fails, and updating the release pull request body deletes the directory it writes the body to.
