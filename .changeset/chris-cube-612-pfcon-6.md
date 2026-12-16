---
'@fnndsc/stratus': minor
---

ChRIS runs CUBE 6.12.0 with pfcon 6.0.7, on a VM and on a cluster (fnndsc/chris 1.2.0), with CUBE's cache and queues.

A VM's `minimal` profile and the chart carry the same pair and the same services. There are five Celery workers, one per class of CUBE's queues: `worker-mains` (`submit,status`), `worker-register`, `worker-heavy` (`register_large,delete`, both with a cold shutdown), `worker-background` (`cleanup,pacs`) and `worker-periodic`. CUBE's shared cache (`CACHE_URL`, which CUBE 6.12 requires) runs on a Dragonfly in cache mode, apart from the broker. pfcon 6 runs each job's copy, upload and delete from `ghcr.io/fnndsc/pfconopjob:6.0.7` (`PFCON_OP_IMAGE`), which a VM deploy pulls. On a VM, both Dragonflies move to v2.0.2 and the broker keeps its queues in a `broker` volume. The `worker` service is now `worker-mains`, and a replay removes the old one. A cluster deploy installs chart 1.2.0 and also waits on `cache`, `worker-register`, `worker-heavy` and `worker-background`.
