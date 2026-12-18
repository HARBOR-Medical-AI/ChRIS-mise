---
'@fnndsc/brasa': minor
---

The /proc index says when it is retrying and what is on disk, in `proc stat`, the warm-up and the prompt.

`proc stat` shows feeds indexed of all roster feeds, jobs indexed, the topology line's retry (`retrying: retry 3 at 15:42:10 — no server response (page timeout 120 s)`), the last instance page's time, and the `on disk` line as `1.3 MB · 5,035 feeds · 15:38`. `proc retry` also cuts a retrying index's pause short. A daemon's warm-up logs each retry as a row and, once something is on disk, an `On disk` row with the same three values. The prompt context carries the index's progress in feeds (`unit: 'feeds'`), its retry, and `procOnDisk`; `procIndex.jobs` is the cache's job count. A restored checkpoint is no longer called complete at once: the index walks the feeds it lacks, after the roster sync, and is complete when the last lands.
