---
'@fnndsc/stratus': minor
---

A cluster's control plane can be one node (single-node OpenShift) as well as three, and never two.

`cluster new --plane 1x8/24` declares a single node in the first availability domain, registered with the Assisted Installer as `control_plane_count: 1`; any count but 1 or 3 is refused with the etcd quorum reason. A single node installs alone: the installer refuses workers beside it, so `--plane 1x…` with workers is refused until workers can join after the install. Cost counts the three load balancers Oracle's stack makes for one node as for three.
