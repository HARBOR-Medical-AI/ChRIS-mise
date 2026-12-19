---
"@fnndsc/stratus": minor
"@fnndsc/argus": patch
"@fnndsc/menu": patch
---

A cluster that was torn down can be built again under the same name. `cluster new <name>` on a torn-down cluster writes a new record and spec, with FIPS off. The build mounts the file system the teardown kept. The last state is saved beside the new one as `torn-down-<when>.json`. In ARGUS, a torn-down cluster now shows a BUILD AGAIN button. It opens the SIZE screen with everything as it was: the sizes, FIPS and the CUBE address. You can change anything there, then press BUILD.
