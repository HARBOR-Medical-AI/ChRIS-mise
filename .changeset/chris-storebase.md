---
'@fnndsc/stratus': patch
---

A ChRIS deployed on an OpenShift cluster can now write to its shared file store, and gets the right core plugins. stratus gives the store to ChRIS's user before ChRIS starts, and registers pl-dircopy, pl-tsdircopy and pl-topologicalcopy where the chart named three other plugins.
