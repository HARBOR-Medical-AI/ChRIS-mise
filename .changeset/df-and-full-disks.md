---
"@fnndsc/stratus": minor
"@fnndsc/menu": minor
---

See how full the disks of a VM or a cluster are with `df` in a stratus session. A VM shows its system and data disks with what Docker keeps on each; a cluster shows its volume claims and its nodes' own disks. `df -h store` reads one.

A ChRIS deploy on a VM now ends by removing the images it replaced, berth images included, and the build cache: left behind, they filled a VM's system disk. A new VM keeps Docker's images on its data disk, and Docker there waits for that disk to be mounted.
