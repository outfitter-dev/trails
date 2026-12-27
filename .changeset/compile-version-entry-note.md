---
'@ontrails/trails': patch
---

`trails compile` no longer suggests adding a version entry as a way past a breaking change, because the compile was still refused afterwards. The message now names the two steps that work, reverting the change or rerunning with `--force`. When a trail changed only its input or output, it also says why a version entry is not enough: a caller that names no version gets the new contract.
