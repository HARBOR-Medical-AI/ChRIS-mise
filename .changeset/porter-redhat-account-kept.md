---
'@fnndsc/porter': patch
---

Your Red Hat service account is asked for once and kept: your next stratus session, or one after a restart, finds it.

porter starts each stratus session with `--redhat-account <porter state>/creds/<identity key>/redhat/service-account.env`, the person's own beside their OCI key. When the file is missing, `cluster build` asks for the client id and secret as before and keeps them there (folder 700, file 600). Before, the session looked under its own sandboxed home, so every new session asked again and kept the answer only there. A session never reads porter's own `~/.config/ocm`, and no one's session reads another's. tug's session is unchanged: its home is the account's own.
