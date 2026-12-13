---
'@fnndsc/stratus': minor
'@fnndsc/menu': minor
'@fnndsc/brasa': patch
---

A stratus session has a home of its own, `/home/<user>`, holding the person's scripts and the host's records.

`cd` alone and `~` land in `/home/<user>` on the daemon's host, and a new session starts there, connected or not. `~/scripts/` is the script library's own folder, the same one `/scripts/mine` shows. `~/vms/`, `~/clusters/` and `~/chris/` hold one read-only file per record this host keeps, whose text is what `vm status`, `cluster status` and `chris status` show of it from the record; secrets never appear, and a write there is refused. `tenant.mise` moves from the tenancy's `clusters/` to the home, so `play ~/tenant.mise` still finds it. The prompt context carries `home`, the session's home directory, from both the stratus and the ChRIS backend.
