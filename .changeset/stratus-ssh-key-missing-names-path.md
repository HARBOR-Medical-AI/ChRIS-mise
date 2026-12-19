---
'@fnndsc/stratus': patch
---

When the nodes' SSH key is missing, a cluster build's preflight says which file it belongs in and what goes there.

The SSH key check reads "no public key at <file>: put there the OpenSSH public key (one line, ssh-ed25519 …) the cluster's nodes will trust", naming the `--ssh-key` file (default `~/.ssh/id_ed25519.pub`). A new stack's plan and the installer say the same.
