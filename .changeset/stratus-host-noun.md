---
'@fnndsc/stratus': minor
'@fnndsc/menu': minor
---

A stratus session declares hosts it did not build and finds the CUBEs running on them, read-only.

`host new <name> --ssh <user>@<address> [--key <file>]` declares a lab server or workstation reached over ssh, and `host new <name> --local` the machine the session runs on; `host forget <name>` drops the record and never touches the host. `host status` reads each host: whether it answers, its container engine (Docker or Podman) and version, and every CUBE running there with its version, its address and whether it answers HTTP, with no credential sent. A CUBE found this way was not deployed by stratus: no secret is held for it and no verb changes it. `chris status` lists it marked found, `~/hosts/<name>` holds each host's record, and `@fnndsc/menu` carries the `stratus.hosts` model and a `found` list on `stratus.chris.status`. The fake cloud's hosts answer as a lab box running miniChRIS.
