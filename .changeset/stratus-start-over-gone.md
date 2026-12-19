---
"@fnndsc/stratus": minor
"@fnndsc/argus": patch
---

A cluster that was torn down can be built again under the same name. `cluster new <name>` on a torn-down cluster writes a new record and spec, with FIPS off. The build mounts the file system the teardown kept. The last state is saved beside the new one as `torn-down-<when>.json`. In ARGUS, the SIZE screen of a GONE cluster now works like + NEW: it opens on the cluster's last sizes, every lever moves, and BUILD sends `cluster new <name>`.
