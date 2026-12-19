---
"@fnndsc/stratus": minor
---

The tenancy now keeps a cluster's spec and a short history, so a torn-down cluster can be built again from any host. The keep (`mise-cluster-<name>`) holds the spec, its DNS zone, CUBE's hosts, the kept file system and the newest 20 history lines (each build's start and end, each teardown), never the kubeconfig or passwords. On a host with no record of the cluster, `cluster new <name>` starts a torn-down cluster over from what the tenancy keeps, and refuses one that is still standing. `cluster status` says whether the spec is kept in the tenancy and how many history lines are kept, or that the tenancy did not answer.
