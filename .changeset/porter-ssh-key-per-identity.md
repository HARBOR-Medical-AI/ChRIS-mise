---
'@fnndsc/porter': patch
---

Your cluster build finds the SSH key kept beside your OCI key, not the session's empty sandbox home.

porter starts each stratus session with `--ssh-key <porter state>/creds/<identity key>/ssh/id_ed25519.pub`, beside the person's OCI key and Red Hat account. Before, stratus looked under the session's own sandboxed `~/.ssh`, which holds nothing, so `cluster build`'s preflight failed with "SSH key: no public key on the host". The operator puts the chosen public key at that path; no one's session reads another's, nor porter's own `~/.ssh`. tug's session is unchanged: its home is the account's own.
