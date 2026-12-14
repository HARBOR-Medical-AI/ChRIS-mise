---
'@fnndsc/tug': minor
---

A new command, `tug`, opens this machine's stratus session in a browser with no ChRIS and no login screen.

`npx @fnndsc/tug` starts porter in its stratus-only mode with tug's defaults and prints the one-time address to open; from another machine, `ssh -L 4182:localhost:4182 <host>` first. See docs/tug.adoc.
