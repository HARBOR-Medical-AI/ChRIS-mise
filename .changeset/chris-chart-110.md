---
'@fnndsc/stratus': patch
---

ChRIS on a cluster installs fnndsc/chris 1.1.0: pfcon 5.3.1 makes plugin Jobs itself, with no pman and no image mirror.

`chris deploy … --on <cluster>` installs chart 1.1.0, whose pfcon 2.0.0 subchart runs pfcon 5.3.1 in one container that makes each plugin's Job itself under the Role `<release>-pfcon-job-creator`; CUBE stays 6.11.0. On a ReadWriteOnce storebase the plugin jobs are pinned with `pfcon.jobs.nodeSelector.kubernetes\.io/hostname`, which pfcon reads as `NODE_SELECTOR`; the chart refuses any `pfcon.pman` key. The chart pulls postgresql, rabbitmq, nats and the heart pod's init image from `docker.io/bitnamilegacy`, so the deploy no longer makes the cluster-wide `bitnami-legacy` ImageTagMirrorSet or waits for the nodes to take it. A cluster that already has that mirror keeps it; nothing pulls through it.
