---
'@ontrails/warden': patch
---

`warden --fix` renames a governed symbol only when it can see the whole rename in one file. Every use must be covered by a declaration in that file, and the new name must be free there. A name that is imported, exported, re-exported, ambient, used in JSX, used as a shorthand property, or shared with an enum member or a parameter property is still reported, now with `review` guidance and no edit. When one use of a name needs review, no use of that name is edited.
