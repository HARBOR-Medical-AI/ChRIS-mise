---
'@fnndsc/stratus': minor
---

CUBE's sign-up is off on a cluster as on a VM; a tenant replay keeps the chosen host; teardown removes the CUBE record.

`values-openshift.yaml` sets `DISABLE_USER_ACCOUNT_CREATION: "true"`, so CUBE's public registration endpoint makes no account on a cluster either. The seed phase makes the smoke journey's test user inside CUBE's server pod with `kubectl exec`, CUBE's own user model, its program and password on stdin and never on the command line, as a VM's deploy makes accounts in CUBE's container; chrisomatic registers only the compute resource and the plugins. `kubectl` joins `helm` and `uv` on the host. `tenant.mise` takes `CUBE_HOST`, `ACME_EMAIL` and `ISSUER`, each empty unless given, and passes each to `chris deploy … --on <cluster>` only when it is given, so a replay no longer passes `--cube-host cube` and moves a chosen host back. The cluster's record keeps each DNS record a ChRIS deploy pointed CUBE's host with (`cubeRecords`); `cluster teardown` removes an A record stratus wrote in the cluster's zone in its `dns` step, beside the cluster's own three, and names in its answer a record the operator added at another DNS host, which stratus never wrote and leaves. The OpenShift values and the placement code now say that `pfcon.pman` is fnndsc/chris 1.0.8's key for the pman container that chart still runs beside pfcon 5.2.3.
