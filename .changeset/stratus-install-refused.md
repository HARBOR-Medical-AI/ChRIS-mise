---
'@fnndsc/stratus': minor
---

A refused OpenShift install fails `cluster build` at once with Red Hat's reason, and FIPS is off and refused (#1681).

Once the install has started, a cluster that Red Hat's installer puts back to ready or insufficient fails the `run` step at the next read. The reason is Red Hat's own, from the cluster's event log, cut to the line that decides it, and the next `cluster build` starts the install again. A new cluster is FIPS off, and `cluster new --fips on` is refused: Red Hat's hosted Assisted Installer cannot install a FIPS cluster. With FIPS on, the build's preflight refuses an SSH key that is not RSA or ECDSA, and names the types that work.
