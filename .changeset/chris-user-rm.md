---
'@fnndsc/stratus': minor
'@fnndsc/menu': minor
---

A CUBE account can be deleted on a VM or a cluster: `chris user rm <name>` lists what goes with it, then asks.

The account is deleted in CUBE's container with CUBE's own user model (on a cluster, CUBE's server pod), the program on stdin. The same program first reads, read-only, what Django's delete would take with it: feeds (named, the first ten), plugin instances, files with uploads and PACS files, folders, group memberships, tokens and any other row by its model. `--force` skips only the question. The admin `chris`, superusers, staff, members of CUBE's admin group and an account CUBE does not hold are always refused. It needs MANAGE: `chris user rm` joins the acting verbs, and its question carries the purpose `stratus.chris.user.remove`, whose yes destroys.
