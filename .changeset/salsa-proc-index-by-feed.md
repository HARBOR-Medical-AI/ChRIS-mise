---
'@fnndsc/salsa': minor
---

The /proc index is built feed by feed and retries a failed feed by itself: one CUBE timeout no longer ends it.

The index never reads CUBE's unfiltered plugin-instance list, which orders by an unindexed column and counts every row on every page: for an identity that sees a million jobs, each 100-row page sorted and counted the whole table. Each roster feed's jobs are read with its own `feed_id=` listing, three feeds at a time (`SWEEP_FEEDS_IN_FLIGHT`): feeds a session visited first, then feeds with running jobs, then the newest. Feeds the cache already holds (a restored checkpoint) are skipped, and the index is complete only when every roster feed is in it. A feed whose walk fails goes to the back of the queue; every walk pauses 5 s, doubling to at most 5 minutes while failures come in a row, and each feed that lands resets the pause. It retries while the session lives (`procTopologyRetryPolicy_set` can bound it). `procTopology_status` reports `retrying` with the try, the last error and the time of the next try; `procTopologyRetry_listen` hears each retry; `procTopology_retry` cuts a pause short; `proc refresh` and a change of identity end the pause and the run. `procTopologyPage_lastMs` gives the last instance page's time; feed walks wait `INSTANCE_PAGE_TIMEOUT_MS` (120 s) per page.
