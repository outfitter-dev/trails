---
'@ontrails/warden': patch
---

`warden --fix` renames a governed symbol only when the whole rename fits in one file. A name that the file imports or exports, that JSX uses, or whose replacement is already taken in the file is still reported, now with `review` guidance and no edit.
