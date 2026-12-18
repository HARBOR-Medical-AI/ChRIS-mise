---
'@fnndsc/argus': minor
---

The INDEX row counts feeds, reads RETRYING with the next try instead of FAILED, and an ON DISK row says what is kept.

`FEEDS 1,200 / 5,035 INDEXED · RETRYING · TRY 3 AT 15:42:10` keeps the running hue, with the last error in its title; `ON DISK 1.3 MB · 5,035 feeds · 15:38` stands below it while saving works, and gives way to FAILED: ON DISK when a write fails. The status strip says FEEDS and RETRYING the same way.
