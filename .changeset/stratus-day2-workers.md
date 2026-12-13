---
'@fnndsc/stratus': minor
'@fnndsc/menu': minor
---

A single-node cluster takes workers after its install, and `cluster grow` adds workers to any installed cluster.

`cluster new solo --plane 1x8/24 --workers 1x4/40` (COMPACT) and `--workers 2x4/40` (BASIC) now build: the node installs alone, as Red Hat's installer requires, and the build's new `workers` step then adds its workers as day-2 workers. The step imports the installed cluster at the Assisted Installer as a day-2 cluster with its own discovery image, makes the machines with Oracle's pinned `add-nodes` stack (wired into the apps load balancer's ingress backends), installs each host, approves each new node's two certificate signing requests by name, and is done when every node is Ready; `workers.json` keeps its progress so a rerun repeats nothing. `cluster grow <name> --workers N` raises the spec's worker count, asks with the cost of the workers it adds, and runs that same step and `verify` again; it never removes a worker. `cluster plan` prices the day-2 workers, `verify` counts them, and a teardown removes their stacks, images and day-2 records first. The menu adds `cluster grow` to the acting verbs and the `stratus.cluster.workers.bill` question.
