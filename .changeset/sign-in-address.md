---
'@fnndsc/stratus': minor
'@fnndsc/menu': minor
'@fnndsc/argus': minor
---

People can sign in to a ChRIS on a cluster at an address of your own, with a certificate browsers trust.

`chris deploy <name> --on <cluster> --porter-host <address>` sets it and the ChRIS keeps it. ARGUS has SIGN-IN ADDRESS on a new Trusted Domain, on CHRIS before its first deploy, and on CHRIS once it is up, with the DNS record to add.

A deploy on a cluster adds that record itself when the domain is at GoDaddy and this host holds its key (`~/.config/stratus/godaddy`). It asks first, or takes `--yes` in a script.

A deploy on a cluster says what it is doing: its jobs are listed on CHRIS, with the one that is running and what it waits for, such as Let's Encrypt checking the addresses.
