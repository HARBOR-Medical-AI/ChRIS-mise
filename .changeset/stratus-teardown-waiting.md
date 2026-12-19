---
'@fnndsc/stratus': minor
---

A teardown step now records what its Resource Manager job is doing: the job's state and its last log line.

`job_run` says it on every poll, for every Resource Manager job (build, teardown, mount, workers); the teardown keeps it on the running step's record and `cluster status` carries it. The teardown's steps are `@fnndsc/menu`'s `CLUSTER_TEARDOWN_STEPS`. The fake cloud's destroy job says it too.
