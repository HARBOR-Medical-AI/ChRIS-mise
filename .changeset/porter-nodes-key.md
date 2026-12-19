---
'@fnndsc/porter': patch
---

A person's cluster SSH key now lives at `creds/<key>/ssh/nodes.pub`; a key under the old `id_ed25519.pub` name still works.

The new name says what the key is for, not its type, since a FIPS cluster takes RSA or ECDSA keys only. The old name is read only while no `nodes.pub` stands beside it: rename the file to retire it.
