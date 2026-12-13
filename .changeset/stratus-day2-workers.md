---
'@fnndsc/stratus': minor
'@fnndsc/menu': minor
---

Every cluster's workers now join once its control plane is installed, and `cluster grow` adds workers to a cluster.

The control plane installs alone, one node or three, with the cluster's stack at compute count 0. The build's new `workers` step then adds the spec's workers as day-2 workers, so `cluster new solo --plane 1x8/24 --workers 1x4/40` (COMPACT), `--workers 2x4/40` (BASIC) and `--plane 3x8/24 --workers 3x4/40` (STANDARD) are built by one mechanism. The step imports the installed cluster at the Assisted Installer as a day-2 cluster with its own discovery image, makes the machines with Oracle's pinned `add-nodes` stack (wired into the apps load balancer's ingress backends), installs each host, approves each new node's two certificate signing requests by name, and is done when every node is Ready; `workers.json` keeps its progress so a rerun repeats nothing. `cluster grow <name> --workers N` raises the spec's worker count, asks with the cost of the workers it adds, and runs that same step and `verify` again; it never removes a worker. A cluster installed earlier with its workers keeps them, and grow adds beyond them. `cluster plan` prices the day-2 workers, `verify` counts them, the OCI preflight no longer refuses workers, and a teardown removes their stacks, images and day-2 records first. The menu adds `cluster grow` to the acting verbs and the `stratus.cluster.workers.bill` question.
