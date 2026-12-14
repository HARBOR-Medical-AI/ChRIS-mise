# @fnndsc/tug

TUG Unlocks Ground: this machine's stratus session, served on loopback with no ChRIS behind it.

```sh
npx @fnndsc/tug            # prints a one-time address: open it in a browser on this machine
npx @fnndsc/tug --help
```

tug is porter in its stratus-only mode. It binds loopback only (port 4182 by default) and is never given a public name. From another machine, forward the port: `ssh -L 4182:localhost:4182 <host>`, then open the address tug printed there.

The session acts with this account's own cloud credentials (`~/.oci/config` when there is one; with none it reads this machine's hosts only). It starts read-only; MANAGE, which may change and bill the cloud, is asked for in the session and confirmed there.

The design is in [docs/tug.adoc](https://github.com/HARBOR-Medical-AI/mise/blob/main/docs/tug.adoc).
