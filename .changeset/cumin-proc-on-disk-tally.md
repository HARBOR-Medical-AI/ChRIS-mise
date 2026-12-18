---
'@fnndsc/cumin': minor
---

The /proc checkpoint writer says how much is on disk: the folder's bytes and the feeds saved, kept as it writes.

`procCheckpointKeeping_get` now carries `bytes` and `feeds` beside `writtenAt` once anything is on disk; the folder is read once when the writer starts and tallied on every write and removal after, never scanned for a readout. `procCheckpointKeeping_listen` hears each change. `pluginInstancesPage_get` takes an optional timeout, and `INSTANCE_PAGE_TIMEOUT_MS` (120 s) is the wait the /proc index gives one page of a feed's jobs.
