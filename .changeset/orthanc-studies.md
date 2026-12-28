---
'@fnndsc/stratus': minor
'@fnndsc/menu': minor
'@fnndsc/argus': minor
---

Choose where Orthanc keeps its studies on a cluster: with CUBE's files, or on a disk of its own. On the TD controller's CHRIS, COMPLETE brings ORTHANC STORAGE; in a line it is `chris deploy --studies shared` or `--studies <GiB>`. Sharing is the default and has no size; a disk of its own can grow later and never shrinks. Where ChRIS's files are on a file store, DATA now says that it grows as files arrive instead of showing a size.
