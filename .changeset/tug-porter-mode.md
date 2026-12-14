---
'@fnndsc/porter': minor
'@fnndsc/calypso': minor
'@fnndsc/menu': minor
'@fnndsc/argus': minor
---

porter runs in a stratus-only, local-only mode (`porter --tug`): this machine's stratus session, behind a one-time link.

tug binds loopback only (port 4182 by default, any other address refused) and serves none of porter's ChRIS routes. The address it prints carries a one-time pass, taken on first load for an HttpOnly, SameSite=Strict `tug_session` cookie, after which the browser is sent on with the pass gone; a second use is refused. Every request must name tug's loopback address in its Host, and its Origin when it says one. Running tug again while one is up prints a fresh address for that one. The session runs on this account's own credentials (`~/.oci/config` when present), starts read-only, and is raised to MANAGE by a confirmation: calypso takes a local door (`CALYPSO_ELEVATION_CONFIRM`) and says `elevationBy: "confirm"` at attach, and ARGUS's door to MANAGE says THIS NEEDS MANAGE MODE at both doors, what the line does, and how to switch: the ChRIS password at a porter, no password at tug; SWITCH TO MANAGE and CANCEL. The session's stratus records are the operator's own (`$XDG_STATE_HOME/stratus`). A stratus session entered at `?land=domains` opens on TRUSTED DOMAINS. porter's ChRIS mode is unchanged.
