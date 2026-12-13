---
'@fnndsc/stratus': minor
---

A cluster build makes a ReadWriteMany file store on OCI File Storage, and its teardown keeps the file system.

The new `files` step makes the file system outside the cluster's stack and a mount target in the cluster's network, with NFS open to it. After the install the cluster has an `oci-fss` StorageClass beside the default `oci-bv`. `verify` claims a ReadWriteMany volume on it and deletes the claim again. ChRIS's file-store claim goes on the kept file system; Postgres stays on block volumes. A teardown removes the mount and keeps the file system, recorded as kept on purpose in the tenancy. A rebuild of the same name mounts it again. `cluster teardown <name> --all` deletes it. `cluster status` shows the file store's rate per GB-month.
