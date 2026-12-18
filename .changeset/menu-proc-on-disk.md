---
'@fnndsc/menu': minor
---

The prompt contract carries the /proc index's retry, its unit (feeds), and what of it is on disk.

`procWarmup` gains optional `unit` (`'jobs' | 'feeds'`) and `retry` (`attempt`, `error`, `nextAt`), and the prompt context an optional `procOnDisk` (`bytes`, `feeds`, `writtenAt`); an older daemon still parses. `procOnDisk_format` is the one on-disk line every surface draws: `1.3 MB · 5,035 feeds · 15:38`.
