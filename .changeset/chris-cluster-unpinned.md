---
'@fnndsc/stratus': patch
---

ChRIS on a cluster with a file store runs its pods and plugin jobs on any node, no longer pinned to one.

When ChRIS's storebase claim is ReadWriteMany on `oci-fss`, `chris deploy --on <cluster>` turns the chart's pod-affinity workaround off and sets no node selector for pfcon or its plugin jobs. A storebase claim that stays ReadWriteOnce (a cluster without a file store, or a claim kept on `oci-bv`) keeps the workaround and its pinned node as before.
