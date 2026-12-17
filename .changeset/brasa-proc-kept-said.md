---
'@fnndsc/brasa': patch
---

A daemon now says whether its /proc index is kept on disk, in `proc stat` and its warm-up, and why not when it is not.

A daemon that keeps no checkpoint, or whose checkpoint write fails, holds an `On disk` failure that the prompt and ARGUS's INDEX row carry until a later write lands.
