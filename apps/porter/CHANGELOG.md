# @fnndsc/porter

## 0.16.2

### Patch Changes

- Updated dependencies [c07dc35]
- Updated dependencies [48e99b5]
- Updated dependencies [94991ae]
- Updated dependencies [491e345]
- Updated dependencies [974946f]
  - @fnndsc/calypso@0.32.0
  - @fnndsc/cumin@3.34.0
  - @fnndsc/menu@0.48.0
  - @fnndsc/stratus@0.29.0
  - @fnndsc/chell@5.21.6

## 0.16.1

### Patch Changes

- Updated dependencies [1434d92]
- Updated dependencies [b670db3]
- Updated dependencies [b670db3]
- Updated dependencies [6522490]
- Updated dependencies [1434d92]
  - @fnndsc/stratus@0.28.0
  - @fnndsc/menu@0.47.0
  - @fnndsc/chell@5.21.5
  - @fnndsc/calypso@0.31.3
  - @fnndsc/cumin@3.33.2

## 0.16.0

### Minor Changes

- 62c4be4: Get a terminal and a private folder of your own when you sign in to a ChRIS on a cluster. Each person's session runs in its own pod, which reaches CUBE and the internet but no other person's, and files are kept in the cluster's shared file store. A ChRIS deployed earlier is offered ADD BERTHS, and `chris deploy --berths off` goes without them.

### Patch Changes

- Updated dependencies [9d5c724]
- Updated dependencies [62c4be4]
- Updated dependencies [d07f5bf]
- Updated dependencies [96952eb]
- Updated dependencies [c1f1134]
- Updated dependencies [f541ca6]
- Updated dependencies [3b24732]
- Updated dependencies [e44519d]
- Updated dependencies [2536b03]
- Updated dependencies [7270c14]
- Updated dependencies [a8e2b39]
- Updated dependencies [fb77e70]
  - @fnndsc/stratus@0.27.0
  - @fnndsc/menu@0.46.0
  - @fnndsc/calypso@0.31.1
  - @fnndsc/chell@5.21.4
  - @fnndsc/cumin@3.33.1

## 0.15.2

### Patch Changes

- Updated dependencies [4848f30]
  - @fnndsc/stratus@0.26.0

## 0.15.1

### Patch Changes

- Updated dependencies [ed229d8]
- Updated dependencies [739decf]
- Updated dependencies [739decf]
  - @fnndsc/stratus@0.25.0

## 0.15.0

### Minor Changes

- a7c62e3: porter runs in a stratus-only, local-only mode (`porter --tug`): this machine's stratus session, behind a one-time link.

  tug binds loopback only (port 4182 by default, any other address refused) and serves none of porter's ChRIS routes. The address it prints carries a one-time pass, taken on first load for an HttpOnly, SameSite=Strict `tug_session` cookie, after which the browser is sent on with the pass gone; a second use is refused. Every request must name tug's loopback address in its Host, and its Origin when it says one. Running tug again while one is up prints a fresh address for that one. The session runs on this account's own credentials (`~/.oci/config` when present), starts read-only, and is raised to MANAGE by a confirmation: calypso takes a local door (`CALYPSO_ELEVATION_CONFIRM`) and says `elevationBy: "confirm"` at attach, and ARGUS's door to MANAGE says THIS NEEDS MANAGE MODE at both doors, what the line does, and how to switch: the ChRIS password at a porter, no password at tug; SWITCH TO MANAGE and CANCEL. The session's stratus records are the operator's own (`$XDG_STATE_HOME/stratus`). A stratus session entered at `?land=domains` opens on TRUSTED DOMAINS. porter's ChRIS mode is unchanged.

### Patch Changes

- 71a8863: A person's cluster SSH key now lives at `creds/<key>/ssh/nodes.pub`; a key under the old `id_ed25519.pub` name still works.

  The new name says what the key is for, not its type, since a FIPS cluster takes RSA or ECDSA keys only. The old name is read only while no `nodes.pub` stands beside it: rename the file to retire it.

- 73f4b85: Your Red Hat service account is asked for once and kept: your next stratus session, or one after a restart, finds it.

  porter starts each stratus session with `--redhat-account <porter state>/creds/<identity key>/redhat/service-account.env`, the person's own beside their OCI key. When the file is missing, `cluster build` asks for the client id and secret as before and keeps them there (folder 700, file 600). Before, the session looked under its own sandboxed home, so every new session asked again and kept the answer only there. A session never reads porter's own `~/.config/ocm`, and no one's session reads another's. tug's session is unchanged: its home is the account's own.

- ead372f: Your cluster build finds the SSH key kept beside your OCI key, not the session's empty sandbox home.

  porter starts each stratus session with `--ssh-key <porter state>/creds/<identity key>/ssh/id_ed25519.pub`, beside the person's OCI key and Red Hat account. Before, stratus looked under the session's own sandboxed `~/.ssh`, which holds nothing, so `cluster build`'s preflight failed with "SSH key: no public key on the host". The operator puts the chosen public key at that path; no one's session reads another's, nor porter's own `~/.ssh`. tug's session is unchanged: its home is the account's own.

- fe81ebc: tug names itself in lower case at start-up, as the harbour word it is rather than an acronym.
- Updated dependencies [9da46ca]
- Updated dependencies [685b053]
- Updated dependencies [c859037]
- Updated dependencies [19e2d77]
- Updated dependencies [cba0df7]
- Updated dependencies [8c40745]
- Updated dependencies [245568e]
- Updated dependencies [c1fe912]
- Updated dependencies [78f1ba5]
- Updated dependencies [e0a6863]
- Updated dependencies [baf959b]
- Updated dependencies [11906f2]
- Updated dependencies [50d3d26]
- Updated dependencies [19ed33f]
- Updated dependencies [311ba50]
- Updated dependencies [1961e73]
- Updated dependencies [71a8863]
- Updated dependencies [311ba50]
- Updated dependencies [ad19ee4]
- Updated dependencies [c14a673]
- Updated dependencies [73f4b85]
- Updated dependencies [56ab9f8]
- Updated dependencies [8155671]
- Updated dependencies [1cbf984]
- Updated dependencies [71a8863]
- Updated dependencies [5349c0e]
- Updated dependencies [77a21e2]
- Updated dependencies [4c88366]
- Updated dependencies [ead372f]
- Updated dependencies [c8c08c2]
- Updated dependencies [ad19ee4]
- Updated dependencies [1961e73]
- Updated dependencies [ee1c89a]
- Updated dependencies [6f28702]
- Updated dependencies [a7c62e3]
  - @fnndsc/stratus@0.24.0
  - @fnndsc/menu@0.45.0
  - @fnndsc/cumin@3.33.0
  - @fnndsc/calypso@0.31.0
  - @fnndsc/chell@5.21.3

## 0.14.3

### Patch Changes

- Updated dependencies [1c4b6a5]
  - @fnndsc/stratus@0.23.0
  - @fnndsc/menu@0.44.0
  - @fnndsc/calypso@0.30.3
  - @fnndsc/chell@5.21.2
  - @fnndsc/cumin@3.32.2

## 0.14.2

### Patch Changes

- Updated dependencies [65a708f]
- Updated dependencies [a962fb5]
- Updated dependencies [d2ac85f]
- Updated dependencies [1aa7a42]
  - @fnndsc/menu@0.43.0
  - @fnndsc/stratus@0.22.0
  - @fnndsc/chell@5.21.1
  - @fnndsc/calypso@0.30.2
  - @fnndsc/cumin@3.32.1

## 0.14.1

### Patch Changes

- 0fb688c: Close Round 4 S1 findings, redirect/pipe status propagation, and daemon/porter liveness guards.

  How: ARGUS honours `?ws=` only when `__ARGUS_DEV__` is active, keeps dormant group snapshots in `sessionStorage` without canvas thumbnails, and clears `sessionStorage` and `argus.*` `localStorage` keys on `LOG OUT`. `stratus` cluster teardown sweeps unattributed `openshift-tags.*` block volumes only when the compartment is the cluster's own (`clusters/<name>`). `chili` resolves only the parent path (`entry: true`) in `files_rm` and `files_mv` so links are removed or moved as links rather than their targets, refuses `<group> delete <searchable>` when `<searchable>` parses to zero `key:value` filters, and applies `.exitOverride()` to nested Commander programs. `brasa` propagates command failure status through `>` / `>>` redirects and `|` pipelines, refuses unresolved references before truncating a redirect target, and checks `surface_get()` in `capability_require`. `cumin`'s `pacsRetrieve_delete` falls back to `apiRoot_read(client)` when `auth.cubeUrl` is absent. `calypso` attaches error listeners to client WebSockets and host pipe `stdin` streams, and `porter` catches detached recovery/settle promises and bounds `docker exec` by a 10 s timeout and 1 MiB output limit.

- Updated dependencies [0fb688c]
  - @fnndsc/stratus@0.21.1
  - @fnndsc/cumin@3.31.1
  - @fnndsc/calypso@0.30.1

## 0.14.0

### Minor Changes

- ba53bf1: A logout, a switch, or a cookie's hour now ends that browser's cookie for good, and closes what it had open.

  How: a door cookie used to be the session key signed, with nothing the door kept, so a copied cookie worked after logout and across restarts. It now names a grant the door keeps (`door-grants.json`): made by a login or switch that succeeds, ended by the browser's logout, by a switch away, or at `PORTER_COOKIE_HOURS`. The connections opened under a grant are closed when it ends, at its hour even with no traffic: a relayed WebSocket gets close code 4401 at a frame boundary, a boot stream ends. A switch moves the grant in one step, so a logout meanwhile wins. A login whose grant cannot be kept answers 503 and sets no cookie, and a login that fails costs no standing named token. A logout refuses its cookie at once (input on its open wire stops then too); a logout that cannot be written answers 503 and may be asked again. In berth mode the one logout that ended the grant stops the berth in that request, its write or not, ordered against a restart by when it arrived. Every browser signs in once after the upgrade.

- b511627: A door token works only at a door for its own CUBE, and no token change is lost between the door and the CLI.

  How: a token login took the username from the token and rebuilt the identity from the door's current CUBE, so a token could open a same-named person's session on another CUBE; the identity is now the token's own, and a token minted for another CUBE is refused before any cookie or session. A logout by token revokes the token presented, by its hash, not every token of that name. The store is now a folder of versions (`<PORTER_TOKENS_FILE>.d/`): each change is read afresh and published whole as the next version by an exclusive link, so a revocation can never be undone by a concurrent login and no mint is lost to a concurrent one; a token login is one such change, so a token revoked meanwhile is refused. Records of the wrong shape are left out and counted at start. Every folder of the store is opened without following a link and checked as porter's own, every file is read the same way, and the store's I/O no longer runs on the door's event loop. A token's last use is written at most once an hour. The old one-file store is migrated at the first start and left in place, untouched; the store marks beside its file each version it publishes (never lowered) and refuses any read that finds fewer versions than its marks rather than answer from older state. A device code is claimed before its token is minted, so a code submitted twice mints once, and a code that runs out meanwhile authorises nothing; a renewal leaves the token already held standing until chell's poll takes the new one, and of two renewals for one host the newer stands; one that expired before it was collected is refused, and an uncollected one is dropped when its code lapses. Porter now needs Linux, and says so at start elsewhere.

- 1662780: A page somewhere else can no longer act on your session through your browser, and passwords can be tried only so often. A browser sends the door's cookie with any request to the door, whoever wrote the page that made it; porter acted on that cookie alone. It now takes a request that changes something on the cookie, a login by password, and the upgrade that opens a session's wire only when the request's `Origin` is the door's own, and answers 403 otherwise, saying what it answers as. A program with a door token and no cookie is not asked.

  **A porter behind a reverse proxy must be told its public address**: set `PORTER_PUBLIC_ORIGIN` to what browsers type (`https://porter.example.org`; several are comma-separated). Unset, the door answers only as `http://127.0.0.1:<port>` and `http://localhost:<port>`, and every login made through the proxy is refused with a line that says so. porter prints the origins it answers as when it starts. Set `PORTER_TRUSTED_PROXIES` to that proxy as well (`loopback` when it runs on the same machine; an address or a CIDR range otherwise): the door no longer believes `X-Forwarded-For` or `X-Forwarded-Proto` from whoever connects, and without it every visitor is counted as the proxy. `chris deploy` with a porter writes both settings itself.

  calypso asks the same of an attach: no `Origin` (a program), the daemon's own page, or an origin named in `CALYPSO_ORIGINS` (a development server on another port). A download is stopped by `POST`; a `GET` of the stop address is answered 405. ARGUS sends the `POST`.

  chell says the door's origin on its password logins and on the wire, so an older chell is refused by a newer door at a password login and at attach: upgrade chell with the door. A login with a door token is not affected at the login, and is at the attach.

  Failed password logins are counted: ten a minute from one address and five a minute against one name, taken up before CUBE is asked; past that the door answers 429 with `Retry-After`. Only a password CUBE refused counts: CUBE being down or unreachable holds nobody. Device codes: ten a minute per address.

- 3a9dcfa: A session the door starts is no longer given its cookie-signing key, the rest of its environment, or host control.

  How: porter used to start each local session with the whole of its environment, which held `PORTER_SECRET`; a session's shell expands `${NAME}` from its environment, so anyone signed in could read the key and sign a cookie for another person. A session is now given only the names on a list (`src/host/sessionEnv.ts`): the path, account, locale, terminal, editor, certificate and proxy settings it needs, and three daemon settings. No `PORTER_` name reaches it, nor `NODE_OPTIONS`, nor a proxy or door address carrying a user, password, query or fragment (porter names those at start). `CALYPSO_HOST_CONTROL` is no longer passed on: a session beside the door has no host shell, disk or pipes, and only a stratus session armed for spending runs host tasks. Every session also has a home, state and data folder of its own, so chell's history is the person's, not shared; history kept in the shared folder before this does not carry over. Each folder a session is given is made, or found and checked, as a real folder of porter's account inside its state and left 0700; anything else refuses the start. After upgrading: restart every session started before it (each still holds the old environment); rotate `PORTER_SECRET`; and review for rotation every credential such a session could read, both what porter's environment held and, where `CALYPSO_HOST_CONTROL` granted host tiers, the files of porter's account (ssh and cloud keys, saved CUBE logins, porter's environment file).

- bc7547c: An empty or relative XDG folder variable no longer puts caches and state beside the working folder.

  `@fnndsc/fond` exports `xdgDir_resolve(kind, env, home)`: the XDG variable for `config`, `state`, `cache` or `data` when it is set to an absolute path, else the folder under the home; cumin's caches and config, salsa's pipeline packages, stratus's records and scripts, brasa's runner and query records, chell's settings (on Linux; macOS and Windows keep their own folders), door file and history all use it. It also exports `home_expand` (`~` and `~/…` made the home folder), which stratus uses; porter makes a credential path absolute over it, so a `~name` path is no longer read as the home folder. Porter's state root and its berth layout are calypso's (`@fnndsc/calypso/berth` exports `porterStateRoot_resolve`, `porterSessionRuntime_path` and `berthFolder_pathIn`): an empty `PORTER_STATE_DIR` is unset and a trailing `/` is dropped, the same in porter and in calypso's berth scan; porter's `porterStateDir_resolve` is removed. The names one mise program hands another are `@fnndsc/menu`'s (`ATTACH_TOKEN_ENV`, `TERMINAL_ID_ENV`, `CONSOLE_ENV`, `HOST_CONTROL_ENV`, `DOOR_HOST_ENV`, `BERTH_ANCHORS_ENV`, `BERTH_OUTGOING_ENV`, `BERTH_IMAGE_ENV`); calypso and chell no longer export `ATTACH_TOKEN_ENV`, chell no longer exports `DOOR_HOST_ENV`, brasa no longer exports `URL_DOOR_ENV`, `BERTH_ANCHORS_ENV` or `BERTH_OUTGOING_ENV`. The stratus→porter deploy contract is menu's too (`PORTER_ENV_NAMES`, `BERTH_LAUNCHER_ENV_NAMES`, `PORTER_DEFAULT_PORT`, `BERTH_LAUNCHER_SECRET_FILE`, `BERTH_POLICY_FILE`), so a renamed variable does not compile on one side only; stratus no longer exports `PORTER_PORT` and porter's `PORTER_DEFAULT_PORT` is menu's. The daemon's settings a porter passes through to a session are calypso's list (`@fnndsc/calypso/settings`: `OPERATOR_SETTINGS_ENV`, with the elevation door's names), so a new setting is not stripped. `@fnndsc/menu` exports `bytes_format`, which the DICOM readout and the image bar share; brasa no longer exports its own. In ARGUS every pane finds its template's parts with one finder (`pane_find`), and the roster, a feed's facts and the files pane share one compact size form.

  Nothing is migrated. A setup that ran with an empty `PORTER_STATE_DIR`, or an empty or relative `XDG_CONFIG_HOME`, `XDG_STATE_HOME`, `XDG_CACHE_HOME` or `XDG_DATA_HOME`, kept its caches, records and porter state beside the working folder; it now reads and writes under the home (`~/.local/state/porter`, `~/.local/state/…`, `~/.cache/…`, `~/.config/…`) and finds none of what was left behind. Move those folders, or set the variables explicitly to absolute paths. A relative `PORTER_STATE_DIR` is still taken as given.

### Patch Changes

- 8d93d31: A session's berth sits in a folder only its owner can use, and counts only when its daemon proves it wrote it. Without a runtime directory the folder is `<tmpdir>/calypso-<uid>`; folders and records are held to this account (no link, no other owner, nothing wider than 0700/0600) and written by rename, never through a planted link. Each launch writes a probe key into its record and answers `GET /instance?nonce=` with an HMAC proof over its identity, pid and boot time; the discovery request carries no token, and a client attaches only to a record whose daemon proved itself. A daemon of an earlier release cannot prove itself: it is listed as unverified, and neither chell, calypso nor porter starts or adopts beside it. Stop such a daemon once (Ctrl-C at its idle prompt, or its service manager) and start it again. No process removes a berth or the attach note; the next daemon replaces them. The attach note holds no token or attach command any more, only the identity and `calypso --berths`, which gives both for a daemon that proves it is running. Porter refuses to serve, adopt, list or end sessions when its state root's path passes through a folder another account can write (a lab home's `775` `~/.local/state`, say), naming the folder: take group and other write off it, or set `PORTER_STATE_DIR` to a folder on a trusted path (sessions under the old root are not moved). Check with the new porter's `--status` before switching a host over (`docs/porter.adoc`). The unused `discovery_*` exports are removed, along with `berth_remove`, `berthUrl_isAlive` and chell's `berth_probeLive`.
- 9ceee34: A session the door ends is ended once, and nobody is handed it while it is being stopped. The idle sweep no longer forgets a session that was started again while the old one was stopping, a login that arrives during a stop waits for it and then looks afresh, and a daemon that ignores the request to stop is killed and confirmed gone.

  How: the registry counts each ending of a key's session (a restart, a logout, the sweep) and a login reads that count before it looks for the berth and again before it acts, starting over if it moved. The sweep claims an entry on what is true at that moment, runs one at a time, and forgets only the entry it claimed. A stop that the launcher or Docker failed is an error, not "nothing was running": the sweep keeps the session and says so, and a restart ends its boot as failed without starting a second berth. A restart's boot record stands before the old berth is touched, and a login follows it. On a host that runs sessions as processes, `evict` waits for the daemon to go, sends `SIGKILL` after 15 s, and reports a daemon that survives that; a pid adopted from a berth is signalled only while `/proc` says it is still the process that was adopted.

- de44333: Passwords and tokens go only to the CUBE they were meant for, never to an address it points elsewhere. When stratus reads a ChRIS's accounts page by page with the admin's credentials, each next page is resolved against the page it was named on (a link with only a query keeps that page's path) and asked of the configured CUBE address with only the resulting path and query; a next page that would land on another host, or that names a page already read, is refused and the accounts are reported as not read; a blank next link ends the walk; and a redirect is not followed. Porter's login posts the password to CUBE's `auth-token/` without following a redirect (a 307 or 308 would have sent the password on): a redirect is reported as CUBE not answering. A login waits at most 15 seconds for CUBE, as the admin check does, and a login whose answer stalls or is unreadable after CUBE accepted it is reported as CUBE unavailable rather than as an internal error. Salsa's unused `pipeline_getContent`, which sent the token to any address it was given, is removed; read a pipeline's source with `pipeline_sourceGet`.
- cbe6af3: Decompose high-complexity functions into focused RPN-named helpers and clear all shape ratchet ceilings to zero.
- 346dc21: One grammar reads terminal escapes everywhere: a code cut across two writes or an OSC link no longer leaks into words.

  `@fnndsc/menu` holds the escape grammar, one ECMA-48 state machine: CSI and its one-byte C1 form, OSC to BEL or either ST, DCS, SOS, PM and APC to either ST, charset and two-byte escapes, CAN and SUB aborting, a long string control discarded with bounded memory, its kept payload counted in the UTF-8 bytes of whole characters. An SGR's `:` subparameters keep their structure, so `38:2::255:0:0` draws red and `4:0` ends an underline (`4:2`–`4:5` draw double, curly, dotted and dashed ones); a character cut between a surrogate pair's halves, or with a sequence between them, is handed over whole; chell's row counter counts what the terminal is actually handed; a byte stream keeps a leading U+FEFF as the string face does. It reads a whole text (`ansi_strip`, `ansi_width`, `ansi_present`, `ansi_tokenize`, and `ansi_renderHtml` rebuilt on it) or a stream (`AnsiTokenizer` for typed tokens, `AnsiPlainStream` for words, from strings or UTF-8 bytes), and a text reads the same however it was cut; `textChunkings_list` and `byteChunkings_list` give a stream reader's tests the cuts. It also states the terminal state mark (`TERMINAL_STATE_OSC`, `TerminalState`, `terminalState_render`, `terminalState_parse`, `terminalState_isRunning`) that chell writes and ARGUS reads. The engine's pipe and tee boundary, a joblet's log (each channel its own stream), `ls`, `lolcat`, the notes, stratus's plugin rows, the daemon face's and console cage's log (each stream read on its own onto the one screen line, the line not yet ended replayed at the final handover), chell's row counter (a cursor save and restore read where they stand, wraps as an autowrapping terminal makes them) and widths, porter's boot rows and a stopped berth's last words (read from the engine's frames in order, each stream decoded whole), chili's widths, and ARGUS's readings, script and TD screens, trek bridge and console stream all use it. brasa no longer exports `ansi_strip`, and ARGUS's `answerModel` no longer exports `ansi_strip` (take menu's). A listing look (`ListingLook`, `@fnndsc/fond`) now measures its own coloured names (`name_width`), so fond reads no escape itself. A colour set on one line of the ARGUS console now goes on into the next, as on a terminal. `npm run lint:seam` refuses an escape pattern outside menu's grammar, and an inline comment cannot excuse one.

- 4cac85a: Every record a session keeps is written by one writer, durably, and a kept VM's spec now lives in its state.json.

  `@fnndsc/fond` exports `recordFile_write` and `recordFile_writeAsync`: a fresh short temporary beside the record (`O_EXCL|O_NOFOLLOW`, never one already standing, removed on a failure only because this writer made it), the mode set exactly with `fchmod` unless the caller leaves it to the umask, the file synced, renamed over, and the folder synced; a folder sync that fails reports the commit as unconfirmed instead of throwing. The job runner's records, stratus's kept folders, chell's door tokens, cumin's checkpoints, salsa's pipeline packages, a berth's state and porter's identity files all use it, and `ownFile_write` is its checks over it. Each run of a job now writes its own log (`<source>/logs/<run>.log`, named by the record's new `log`): a restart opens its new log for appending before anything else (so a logs folder it cannot write refuses with the record and the old log untouched), saves its record, and a run picked up again after a daemon restart makes its logs folder again if it is gone; it and removes the previous run's log by that exact name only once the save is confirmed on disk, so a failed restart changes nothing and nothing is ever swept; a record written before keeps reading `<id>.log`; a record whose source or id is not its file's, or whose `log` names no run, is left alone with its files, and a log that cannot be read is said so and kept. A stratus cluster, network or VM keeps its spec inside `state.json` beside its state, so a declaration is one write and every writer of a record carries the spec forward; `cluster new` on a kept cluster, a VM found in the tenancy and a VM adopted from the vault each declare in one write (`ClusterStore.spec_declare`, `SpecStore.declare` with `at` and `record_change`). At daemon start (not when a backend is made) each kept folder's legacy `spec.yaml` is folded into its `state.json` once, by the folder's own name; a folder whose document names another, holds a different spec, or whose legacy file is not UTF-8 text is reported on the daemon's error stream and left as it was, a record the settle cannot read is refused and never quoted, a root that cannot be listed is reported and the other roots settle on, and a legacy file is removed only when the document read back holds its exact bytes. An explicit declaration whose write is confirmed retires the folder's legacy `spec.yaml` itself; a declaration adopted from the tenancy or the vault (`SpecStore.declare` with `adopted`) never removes it. A cumin roster or a salsa package store whose commit is unconfirmed removes no shard and stays due to be written again, and a removed cumin feed's shard goes only in a confirmed roster's sweep. A daemon older than this change reads a settled folder as having no spec.

- 2a6b412: The door's routes each live with their owner, and the door answers exactly as before.

  How: `app.ts` builds the door and registers its routes; each route group is a module of its own under `src/routes/`: the shared door state (`context.ts`, with the renewals waiting to be dropped), the request readers, the pages, `/berths`, the door tokens, the login, the session's restart, switch and logout, the boot stream, and the session mount with its wire. The login is a sequence of named steps (bearer, password, device code, the rounds, the commit) in the order it always ran.

- bf4506b: Close Round 3 audit findings across script resolution, alias invalidation, grant writes, seed status, and CLI exits.

  - **`@fnndsc/chell`**: `script_execute` canonicalizes the verified local script path with `realpathSync.native` so symlinked parent components followed by `..` prove and play the exact physical script file opened on disk.
  - **`@fnndsc/cumin` & `@fnndsc/brasa`**: `ListCache` exposes `stamp_isStale` and `resolvedPath_get` publicly, persists and restores optional `resolvedPath` targets across listing checkpoints, and evicts or dirties matching alias entries when `cache_invalidate`, `cache_invalidateTree`, `cache_markDirty`, or feed-roster invalidation touches the underlying store folder or feed.
  - **`@fnndsc/porter`**: `GrantStore.file_write` writes `door-grants.json` through `recordFile_writeAsync` so `0o600` permissions hold under restrictive umasks (`0o777`), and `HitLimit.hit_wait` shares the full-table admission check (`full_wait`) with `hit_take`.
  - **`@fnndsc/stratus`**: `seedJob_wait` and `seedResult_summarize` validate Kubernetes job `succeeded`/`failed` counts as nonnegative `int32` integers and honor terminal `Failed=True` job conditions before issuing a provisioning receipt.
  - **`@fnndsc/chili`**: `run`, `FileGroupHandler.files_share`, and `FileController.files_share` record a nonzero `process.exitCode` via `chiliExitCode_note` only on standalone CLI invocations outside `chili_capture`, so embedded `run_capture` callers never have their `process.exitCode` overwritten.

- 9232cf1: Close final security boundary findings across porter, fond, salsa, brasa, and chell.

  - **`@fnndsc/porter`**: `ProcessHost.boot_run` attaches an `'error'` listener to the spawned child and escalates timed-out boots from `SIGTERM` to `SIGKILL` after the stop wait; `GET /auth/device/:code` enforces the per-client `deviceHits` rate limit alongside `POST /auth/device`.
  - **`@fnndsc/fond`**: `privateTemp_write` sets mode `0o600` explicitly after creation so restrictive process umasks cannot leave the temporary file un-writable, and `ownFile_read`/`ownFile_write` refuse owner-executable (`0o700`) regular record files.
  - **`@fnndsc/salsa`**: `files_listRecursiveChecked` records folders whose file or directory group fails or returns an incomplete walk in `refused`, and `files_path_isDirectory` checks parent directories with `files_listWhole` instead of treating failed or truncated listings as non-directories.
  - **`@fnndsc/brasa` & `@fnndsc/chell`**: `folderListing_keep` checks invalidations on the resolved store path as well as the logical alias path before caching a listing, `script_execute` proves its local script path (`hostFile_prove` / `hostFiles_take`) so `chell -f` reads the local script even when disconnected, and `upload` includes both `targetPath` and `actualTargetPath` in its envelope model receipt.

- f8b18cc: Administrator and login tokens go only to the CUBE you connected to, never to where it redirects.

  Administrative requests (local accounts, plugin registration) went to whatever administrative address CUBE's root advertised and followed any redirect, so a hostile CUBE, or anything able to redirect, could collect the administrator's token. They now go to the advertised address only when it shares the API root's origin, refuse it otherwise before anything is sent, follow no redirect, and treat a redirect as a refusal. `plugin_registerWithAdmin` now posts through the same administrative upload. Reading a file shared with you (through CUBE's file browser) now sends your token only to CUBE's own origin: a file address CUBE names elsewhere is refused before anything is sent, and neither the listing nor the download follows a redirect. Porter's read of who a token is (berth sessions) likewise follows no redirect (#1562).

  These requests now go through one guarded request: logins (user and administrator), the token check, discovery of the administrative address, administrative requests, uploads, file lookups, and the bytes of your own, PACS and pipeline files. Other chrisapi calls (folder moves and deletions among them) still go through the chrisapi SDK and are not covered. Each guarded request is held to the origin of the API root the client was made with (no address with a username or password in it), follows no redirect, and releases the body of anything it refuses. It picks a proxy per address exactly as chrisapi's axios does (`HTTPS_PROXY` for https, `HTTP_PROXY` for http, `NO_PROXY` matched the same way, by `proxy-from-env`); cumin now depends on `undici` and `proxy-from-env` for this. A file whose download address is blank is refused rather than read from the API root, and a file's size is still reported when its download address is refused. A download no longer has a whole-transfer deadline: it fails only when CUBE falls silent, which now also ends the request, and destroying a download stream mid-read abandons the request.

  How long CUBE has to begin answering: 30 seconds for most guarded requests; up to 120 seconds to discover the administrative address, so an administrative command against a CUBE that does not answer waits that long before saying it lacks administrator access; 30 seconds in all for the token check; 10 minutes for a PACS file; and no limit for a download stream (`file_downloadStream`) or an upload, which are watched for stalls instead. When your own copy of a file is refused (403) and the file browser's is refused too, the 403's reason is the one you see.

  A file is looked up by id at CUBE's own routes under the configured API root (`userfiles/<id>/`, `pacs/files/<id>/`, and `pipelines/sourcefiles/search/?fname_exact=…`), not at whichever collection CUBE's root advertises. The login address is resolved below the API root, so a root given without a trailing slash cannot name another host; a query or fragment on the root is dropped. An administrative address, cached or advertised, is checked against the API root before any administrative command proceeds, and a blank or foreign one counts as no administrator access. A refused login says only its HTTP status, never what CUBE answered; a token check answered with a redirect is reported with the redirect's status.

  API changes in cumin: `ChrisIO.file_upload` (with its rename-on-collision, which used addresses CUBE advertised) and the unused `dummy_upload` are removed; use `file_uploadReceipted`. `authToken_get` (which takes the API root as an optional fourth argument), `apiRoot_parse`, `files_list` and `fileById_read` are exported; `FileBytesSource.getFileBlob` now resolves to an `ArrayBuffer` and `getFileStream` to `{ data, headers }`. Salsa's administrator login uses `authToken_get` and follows no redirect, and salsa reads the API root with `apiRoot_parse`.

- 06af0d7: Internal: what the page and the porter say of the LCARS beeps matches what ships.

  The four LCARS beeps (`public/sounds/*.mp3`) are kept in the repository and ship in argus by the operator's decision, with the right to redistribute them recorded; the page's comments and `sounds:import` no longer say they are gitignored or forbidden. porter's `PORTER_SOUNDS_DIR` is described as a deployment's own sounds kept outside the install.

- c72bd18: Internal: code that nothing called is gone, and nothing anyone runs behaves differently.

  fond no longer exports `placed_isOwn`, which no package used. The rest was never reachable from outside its own package: cumin's job monitor and activity class, chell's old `chell.ts` barrel, salsa's second PACS result decoder, brasa's wildcard shim and the wildcard expanders only its tests called, stratus's per-command `*_run` wrappers (its tests now declare the command and run it the way the shell does), and options and hooks no caller set. A porter launcher start checks a cohort with one function, and a followed start still refuses a bad one with 400 before its stream begins.

- Updated dependencies [8d93d31]
- Updated dependencies [80811d8]
- Updated dependencies [730da29]
- Updated dependencies [9ad35e1]
- Updated dependencies [ed2170f]
- Updated dependencies [1d13ae8]
- Updated dependencies [c7c235e]
- Updated dependencies [2017b1f]
- Updated dependencies [8431c66]
- Updated dependencies [02ad86f]
- Updated dependencies [5939023]
- Updated dependencies [d2e88bb]
- Updated dependencies [767a66d]
- Updated dependencies [4f6862c]
- Updated dependencies [4f6862c]
- Updated dependencies [59ddcbd]
- Updated dependencies [1662780]
- Updated dependencies [cef6948]
- Updated dependencies [616b812]
- Updated dependencies [6401a32]
- Updated dependencies [1fae4d9]
- Updated dependencies [8eed0e8]
- Updated dependencies [10f9359]
- Updated dependencies [cb3de69]
- Updated dependencies [93ad44c]
- Updated dependencies [de44333]
- Updated dependencies [139ec23]
- Updated dependencies [0771098]
- Updated dependencies [bc7547c]
- Updated dependencies [2691e29]
- Updated dependencies [2a6b412]
- Updated dependencies [2fc15cb]
- Updated dependencies [e887420]
- Updated dependencies [2a6b412]
- Updated dependencies [23f3fdf]
- Updated dependencies [8c9b531]
- Updated dependencies [23f3fdf]
- Updated dependencies [fe49411]
- Updated dependencies [569270b]
- Updated dependencies [cbe6af3]
- Updated dependencies [26419a8]
- Updated dependencies [2f75ae6]
- Updated dependencies [15271c3]
- Updated dependencies [2fec463]
- Updated dependencies [346dc21]
- Updated dependencies [17ca76b]
- Updated dependencies [4cac85a]
- Updated dependencies [9b74e1e]
- Updated dependencies [51522c9]
- Updated dependencies [bf4506b]
- Updated dependencies [9232cf1]
- Updated dependencies [4f6862c]
- Updated dependencies [d280b00]
- Updated dependencies [d2be029]
- Updated dependencies [3416bee]
- Updated dependencies [f8b18cc]
- Updated dependencies [e273b98]
- Updated dependencies [1a09210]
- Updated dependencies [c72bd18]
- Updated dependencies [4ea7c28]
- Updated dependencies [6ccc4ab]
- Updated dependencies [12fd337]
- Updated dependencies [aa0f895]
- Updated dependencies [4fce5df]
- Updated dependencies [0e565a4]
- Updated dependencies [d6e49b7]
  - @fnndsc/fond@0.7.0
  - @fnndsc/calypso@0.30.0
  - @fnndsc/chell@5.21.0
  - @fnndsc/cumin@3.31.0
  - @fnndsc/stratus@0.21.0
  - @fnndsc/menu@0.42.0

## 0.13.4

### Patch Changes

- f59ee5c: The CLOUD tile always answers: a busy console shows the press as queued, and a berth door says why it has no cloud.

  A line a control presses while another runs (or before the session's first prompt) used to wait with no echo, so a tile could look dead; it now stands in the transcript as `queued` and runs in place. On a porter that starts berths, `stratus oci` moved the cookie to a cloud session the porter then refused, dropping the person on a failed greet without their ChRIS session; the porter now refuses the switch first, by name, and leaves the cookie alone.

  - @fnndsc/chell@5.20.13

## 0.13.3

### Patch Changes

- Updated dependencies [6ed12c8]
- Updated dependencies [4550d33]
  - @fnndsc/stratus@0.20.0
  - @fnndsc/calypso@0.29.15
  - @fnndsc/chell@5.20.12

## 0.13.2

### Patch Changes

- 3aa9d0e: A berth login is no longer refused while the berth is alive and still warming up.

  A daemon session listens and writes its berth file once it has connected to CUBE and listed `/bin`; the person's feeds, `/PUBLIC`, `/SHARED`, the groups and the PACS query index warm with it already answering, and Engine Ready is said when the last of them settles. While they run, every prompt context names them (`warmupPending`): chell's prompt says `[warming: public queries]` and ARGUS's status strip `WARMING PUBLIC QUERIES`. The berth launcher waits for the berth file as long as the container runs and its log moves, refusing a berth that stopped (with its last lines), one whose log wrote nothing for 90 s, or one still starting after 240 s; a login while a berth runs with no berth file yet joins that wait instead of being refused with `no berth file yet`.

  porter's login page shows a berth's own boot rows as it boots: the launcher follows the berth's log once, for its wait and for the page, and relays each line to porter (a start asked with `?follow=lines` is answered as NDJSON, the lines then the answer); the attach token is taken out by the launcher and again by porter, which settles an open `[PENDING]` row in place as it does for a session beside it. A launcher from before answers plainly and is read as before.

- Updated dependencies [3aa9d0e]
- Updated dependencies [a1a900b]
  - @fnndsc/menu@0.41.2
  - @fnndsc/calypso@0.29.13
  - @fnndsc/chell@5.20.10

## 0.13.1

### Patch Changes

- 382c1a6: A berth now knows which image it runs, so `berth close` records it in `berth.json`.

  The launcher sets `MISE_BERTH_IMAGE` on each berth it makes: the tag it runs with the digest the host holds for it (`…/mise-berth:latest@sha256:…`), or the tag alone when the engine names no digest. A berth already running keeps no such name until it is made again.

- Updated dependencies [382c1a6]
- Updated dependencies [8542e36]
- Updated dependencies [8542e36]
  - @fnndsc/chell@5.20.9
  - @fnndsc/menu@0.41.1
  - @fnndsc/calypso@0.29.12

## 0.13.0

### Minor Changes

- 807ada4: A berth has a place of its own to write ChRIS data into, `/anchors`, beside one `/outgoing` for its results. Both are on one work volume per person, `<prefix>-<key>-work`, labelled `org.fnndsc.mise.berth.volume=work` and given to the person's uid by the launcher's root helper, which makes `anchors/` and `outgoing/` in it; the berth mounts them by subpath, both writable, and has no `/incoming`. The berth names the two places to its session as `MISE_BERTH_ANCHORS=/anchors` and `MISE_BERTH_OUTGOING=/outgoing`. The cohort porter names selects no volume: it is the berth's label and `MISE_COHORT`, and stays in the launcher's API so a porter and a launcher of different releases still speak. A person's `…-cohort-none` volume is kept, and its `outgoing/` is copied into the work volume once, as that is made. A berth running on the cohort volume's mounts is made again at its next start rather than handed back. `berthNames_derive` takes no cohort and returns `work` and `cohortLegacy` in place of `cohort`; `berthPlaces_check` says whether a container's places are the work volume's, and `volumesOwnScript_build` is the helper's command.

### Patch Changes

- @fnndsc/calypso@0.29.11
- @fnndsc/chell@5.20.8
- @fnndsc/stratus@0.19.1

## 0.12.2

### Patch Changes

- e2806c4: A file of any size can be posted through the porter. A body under a session's mount goes on as it arrives, never held or refused by size. The porter's 1 MiB body limit answered a posted file 413 (and 500 when it came form-typed); the daemon's own limit on `POST /vfs` (256 MiB) is the only one now, and a request with a body has no relay deadline while the daemon puts it in CUBE. An answer that stops part way after its 200 is a line in the porter's log (`the file stopped arriving part way: /vfs <path> after n bytes of m (<cause>)`), and a socket the session closed before answering reads `the session closed the connection before it answered (<cause>)` rather than `the session did not answer`.
- Updated dependencies [e2806c4]
- Updated dependencies [e2806c4]
  - @fnndsc/calypso@0.29.9
  - @fnndsc/cumin@3.30.4

## 0.12.1

### Patch Changes

- acd7abd: A berth's container carries its person's name, so `docker ps` on a spoke says whose each berth is. The name is `<prefix>-<user>-<key>` (`mise-berth-rudolphpienaar-5547f8aaaf8cf914`), the user spelled as the berth's wire spells them; the key stays, so two identities whose user names are spelled alike, or one person on two CUBEs, have containers apart. The volumes and the wire keep their names, and with them each person's home and cohort data. A container under the name without the user (`<prefix>-<key>`) is still that person's berth: `status` reads it, it holds its place in the spoke's room and keeps its wire through the launcher's sweep, and the launcher stops and removes it when that person's berth is started or stopped, so nobody has two. `berthNames_derive` returns it as `containerLegacy`, and `berthName_matches` says whether a container's name is a berth's.

## 0.12.0

### Minor Changes

- c0990b3: A berth always starts from the latest berth image, which the launcher pulls before it makes one. `BERTH_IMAGE_DEFAULT` is `ghcr.io/harbor-medical-ai/mise-berth:latest`, a tag the Berth image workflow moves at every build on main, and `BERTH_IMAGE_SOURCE` is gone with the digest pin it recorded. Before the launcher makes a berth from the image (never when it hands back one already running) it asks the engine to pull it, so a moved tag is followed with no redeploy. A pull that fails, or gives no answer in two minutes, is one line in the launcher's log and the berth is made from the copy the host holds; with no copy the start is refused, saying why. The image itself is built from the calypso and chell latest on npm, and `make deploy` builds it on main after each publish.

### Patch Changes

- Updated dependencies [c0990b3]
  - @fnndsc/stratus@0.19.0

## 0.11.1

### Patch Changes

- 67ca707: A berth starts from the image built for porter 0.11.0, so its calypso and chell match the porter that opens it.

## 0.11.0

### Minor Changes

- fe455c9: A CUBE administrator can read every person's berth from the door at `/berths`, over HTTPS with no SSH. It shows who has a berth running and what it uses, and who has only a home kept. porter hands the caller's token or Basic credentials to CUBE and answers an administrator alone (401 with none or refused ones, 403 for any other user). The berth launcher reads the berths through its local API, so porter never touches the container engine. A client may ask ten times a minute (429 with `Retry-After` past that), and CUBE's verdict on one header is kept for 30 s, so the route cannot be used to make porter hammer CUBE. A porter that starts no berths says so.

### Patch Changes

- 6223aeb: A ChRIS's settings show BERTHS, BERTH CPU and BERTH MEMORY, edited in place like PORTER. The CHRIS and SPEC bands say how many berths the machine holds. porter reads the berth capacity rule from menu. The CHRIS band adds the count at the line's limits once they differ from what runs. porter counts the host's memory in whole GiB.
- Updated dependencies [6223aeb]
- Updated dependencies [fe455c9]
  - @fnndsc/stratus@0.18.0
  - @fnndsc/menu@0.41.0
  - @fnndsc/chell@5.20.6
  - @fnndsc/calypso@0.29.7
  - @fnndsc/cumin@3.30.3

## 0.10.0

### Minor Changes

- d5598fc: Porter can start each person's session in a berth of their own, started by the new berth launcher, when turned on. `berth-launcher`, porter's second program, is the one process that holds the container engine: porter asks it, with a secret both read from a 0600 file, to start, stop or report a person's berth, and it fixes everything else (the pinned mise-berth image, the person's CUBE id as uid and gid, their home volume, `/incoming` read-only and `/outgoing`, the token on a tmpfs written on stdin, CPU, memory and process limits from the spoke's policy, every capability dropped, a read-only root, a wire of the berth's own shared with porter and a cube-net that carries only the CUBE API and blocks berth from berth, and one volume per person and cohort for `/incoming` and `/outgoing` beside the home) and refuses a full spoke naming who holds it. With `PORTER_BERTHS=launcher` a login reads the person's CUBE id and asks for their berth, `!` lands in that container, a later login's token reaches the berth already up, and a logout stops it and keeps its volumes; without it porter starts sessions beside itself as before.

### Patch Changes

- 750a7ac: A berth can reach a CUBE published on its own host by the name porter uses, through `BERTH_CUBE_HOST`. Set to CUBE's name, the launcher reads cube-net's gateway and gives every berth that name as a host line at it; a cube-net with no gateway refuses to start the berth, saying so. Unset, a berth resolves CUBE by public DNS as before.

  The launcher also joins a porter made again back to the wires of berths already running, removes a socket an earlier run left before it starts, and removes the volumes it made when it could not give them to the person, so the next start gives them anew.

- Updated dependencies [750a7ac]
  - @fnndsc/stratus@0.17.0

## 0.9.16

### Patch Changes

- Updated dependencies [0f87832]
  - @fnndsc/menu@0.40.0
  - @fnndsc/stratus@0.16.0
  - @fnndsc/chell@5.20.4
  - @fnndsc/calypso@0.29.6
  - @fnndsc/cumin@3.30.2

## 0.9.15

### Patch Changes

- Updated dependencies [8f565de]
  - @fnndsc/stratus@0.15.0
  - @fnndsc/menu@0.39.0
  - @fnndsc/chell@5.20.2
  - @fnndsc/calypso@0.29.5
  - @fnndsc/cumin@3.30.1

## 0.9.14

### Patch Changes

- Updated dependencies [77dacda]
  - @fnndsc/stratus@0.14.0

## 0.9.13

### Patch Changes

- Updated dependencies [de5a6bf]
  - @fnndsc/chell@5.20.0
  - @fnndsc/cumin@3.30.0
  - @fnndsc/menu@0.38.0
  - @fnndsc/calypso@0.29.4
  - @fnndsc/stratus@0.13.1

## 0.9.12

### Patch Changes

- a00da3e: Porter's health answer names its version, so a deploy that would replace porter can say which version it replaces.
- Updated dependencies [a00da3e]
- Updated dependencies [a00da3e]
- Updated dependencies [3636084]
- Updated dependencies [49d2d5f]
- Updated dependencies [a41fd9b]
- Updated dependencies [6566de4]
- Updated dependencies [3636084]
- Updated dependencies [f6424bc]
- Updated dependencies [015cefb]
- Updated dependencies [2f4f3b3]
- Updated dependencies [7ad165e]
- Updated dependencies [a9925d7]
- Updated dependencies [38474eb]
- Updated dependencies [90b360f]
- Updated dependencies [13842b6]
- Updated dependencies [4e2ce55]
- Updated dependencies [77aae9e]
- Updated dependencies [e3e58dd]
- Updated dependencies [d4a8892]
- Updated dependencies [e20fe22]
- Updated dependencies [ecb4a20]
- Updated dependencies [2285cce]
- Updated dependencies [ecb4a20]
  - @fnndsc/menu@0.37.0
  - @fnndsc/stratus@0.13.0
  - @fnndsc/calypso@0.29.3
  - @fnndsc/chell@5.19.16
  - @fnndsc/cumin@3.29.10

## 0.9.11

### Patch Changes

- Updated dependencies [352794c]
- Updated dependencies [352794c]
  - @fnndsc/menu@0.36.0
  - @fnndsc/stratus@0.12.0
  - @fnndsc/calypso@0.29.2
  - @fnndsc/chell@5.19.15
  - @fnndsc/cumin@3.29.9

## 0.9.10

### Patch Changes

- Updated dependencies [2c02bd2]
- Updated dependencies [28a2e89]
- Updated dependencies [274ef4c]
- Updated dependencies [289c9f8]
- Updated dependencies [2c02bd2]
- Updated dependencies [2c02bd2]
- Updated dependencies [274ef4c]
- Updated dependencies [28a2e89]
  - @fnndsc/menu@0.35.0
  - @fnndsc/stratus@0.11.0
  - @fnndsc/chell@5.19.14
  - @fnndsc/calypso@0.29.1
  - @fnndsc/cumin@3.29.8

## 0.9.9

### Patch Changes

- 7d04522: A stratus session restarted from the browser keeps its door, so it can still be raised to MANAGE.

  RESTART relaunched a stratus session without the door porter names at login (the CUBE and the user the password is checked against), so the new session was READ with no way up: TEAR DOWN · REFUSED, "this daemon has no door to check a password at". The restart now passes the same door the login does.

## 0.9.8

### Patch Changes

- 5fb12ff: A switch to the cloud session restarts a stratus daemon left up on an older release, on the tier it had.

  The login already restarted a stale ChRIS session; the switch joined a stale stratus one, so a person who logged out and in after a deploy still talked to the old kernel until they pressed RESTART.

## 0.9.7

### Patch Changes

- 74496d1: The door and the greet show no scrollbars: the brain never scrolls and is sized to the card; the boot rows scroll without a bar.

  `overflow-x: auto` on the brain made its box a scroll container on both axes, so on some screens a frame a few pixels taller than the box grew a vertical bar; it is `clip` now, with the face's size clamped to the card's width. The boot rows keep scrolling to their newest line, bar hidden.

## 0.9.6

### Patch Changes

- fa14453: A stratus session porter starts is given its door, so a READ session can be raised with the person's password.

  The daemon reads it from `CALYPSO_ELEVATION_URL` and `CALYPSO_ELEVATION_USER`; `/switch` enters READ unless `spend` is asked (docs/stratus.adoc, D14).

- Updated dependencies [fa14453]
- Updated dependencies [fa14453]
- Updated dependencies [1e3f235]
  - @fnndsc/calypso@0.29.0
  - @fnndsc/menu@0.34.0
  - @fnndsc/stratus@0.10.0
  - @fnndsc/chell@5.19.12
  - @fnndsc/cumin@3.29.7

## 0.9.5

### Patch Changes

- Updated dependencies [e887cbf]
  - @fnndsc/stratus@0.9.0

## 0.9.4

### Patch Changes

- Updated dependencies [ecc91e9]
- Updated dependencies [05ed375]
- Updated dependencies [6f3df8a]
- Updated dependencies [7943b0e]
- Updated dependencies [dde6635]
- Updated dependencies [ecc91e9]
  - @fnndsc/menu@0.33.0
  - @fnndsc/stratus@0.8.0
  - @fnndsc/chell@5.19.10
  - @fnndsc/calypso@0.28.4
  - @fnndsc/cumin@3.29.6

## 0.9.3

### Patch Changes

- Updated dependencies [f6790b6]
- Updated dependencies [da946ab]
- Updated dependencies [1f4503f]
- Updated dependencies [ab459ee]
- Updated dependencies [f6790b6]
- Updated dependencies [68e0136]
- Updated dependencies [8183f6c]
- Updated dependencies [b227791]
  - @fnndsc/menu@0.32.0
  - @fnndsc/stratus@0.7.0
  - @fnndsc/chell@5.19.9
  - @fnndsc/calypso@0.28.3
  - @fnndsc/cumin@3.29.5

## 0.9.2

### Patch Changes

- Updated dependencies [9a58e99]
  - @fnndsc/stratus@0.6.0
  - @fnndsc/chell@5.19.5

## 0.9.1

### Patch Changes

- Updated dependencies [6323634]
- Updated dependencies [f086bc6]
- Updated dependencies [4568c64]
- Updated dependencies [4568c64]
  - @fnndsc/stratus@0.5.0
  - @fnndsc/calypso@0.28.1
  - @fnndsc/menu@0.31.1
  - @fnndsc/chell@5.19.4

## 0.9.0

### Minor Changes

- 0efbb7c: A PULL in ARGUS runs in the background: the console and every other press stay yours while a retrieve goes on. The press sends `pull … &`; the badges follow it as before, each running joblet is a row on the LANE instrument with a STOP that types `kill %N`, the console prints when one starts, ends or waits for an answer, and RESTART names the joblets it would end (#1273).

  A joblet relays its progress, and any model it answers with, to the surface it came from; its task carries its progress. The heartbeat's lane lists the running joblets, calypso answers `GET /joblets` (token-gated), and a porter login that finds a session on older code keeps it, rather than restart it, while joblets run.

### Patch Changes

- Updated dependencies [41769da]
- Updated dependencies [0efbb7c]
- Updated dependencies [b8bc519]
- Updated dependencies [56debd5]
  - @fnndsc/calypso@0.28.0
  - @fnndsc/menu@0.31.0
  - @fnndsc/chell@5.19.2
  - @fnndsc/stratus@0.4.3
  - @fnndsc/cumin@3.29.3

## 0.8.0

### Minor Changes

- 02c20bf: Every function name now says what it does: the 462 that put a preposition where the verb goes are renamed (#1227).

  The style guide names a function `<subject>[Qualifier]_<verb>[Adverb]`. Names such as `answerRows_of`, `seriesUID_ofPath`, `options_toParams` and `ask_onPane` put a preposition in the verb's place, which names the result without saying whether the function derives, parses, builds or renders it. They are now `answerRows_derive`, `seriesUID_parse`, `options_convertToParams` and `askOnPane_await`. A preposition may still qualify the verb (`x_readFromCache`) or the object (`askOnPane_await`); it may not start the method.

  `npm run lint:rpn` (`scripts/rpn-prepositions.mjs`) refuses a function, `const` function or underscored method whose method is, or starts with, `of`, `to`, `with`, `from`, `for`, `by`, `as`, `in`, `on` or `at`, and CI runs it. The exported names change with no aliases kept: nothing outside this repository imports them.

### Patch Changes

- Updated dependencies [f27596d]
- Updated dependencies [a61f844]
- Updated dependencies [fd1711f]
- Updated dependencies [68d496d]
- Updated dependencies [4bc9d87]
- Updated dependencies [02c20bf]
- Updated dependencies [55e2041]
- Updated dependencies [5731276]
  - @fnndsc/stratus@0.4.0
  - @fnndsc/menu@0.30.0
  - @fnndsc/calypso@0.27.0
  - @fnndsc/chell@5.19.0
  - @fnndsc/cumin@3.29.0

## 0.7.0

### Minor Changes

- 682f713: One login reaches your cloud too: `stratus oci` switches a ChRIS session to your stratus one, and `chris` comes back. The porter starts or rejoins it on the OCI key filed under the person's ChRIS identity (`porter --creds <user> --oci <config>`, run on the host), in a home and state of its own, read-only unless `stratus oci --spend` is asked for with `spend` typed; it restarts on the same tier and is adopted after a porter restart. No one reaches another's tenancy through the door (stratus.adoc D14).

### Patch Changes

- 46bc80d: Zod moves to 4.6.7: zod 3 carries a high-severity advisory with no 3.x fix, which failed every build's audit. The advisory is GHSA-mrhx-c7xc-m3w5, memory exhaustion while validating oversized constrained collections. The wire schemas read as before: `.catch` fallbacks, `.default` values, `.passthrough()` and the recursive DICOM tag parse were checked against zod 4. `dicomTagSchema` is typed `z.ZodType<DicomTag, unknown>`; schemas exported from `@fnndsc/menu` are zod 4 schemas, so code that names zod 3's types against them (`ZodTypeDef`, `SafeParseReturnType`) has to move too. A boundary reason now renders a symbol in a path instead of throwing. salsa's nested lockfile, which only the audit reads, overrides zod until a `@fnndsc/menu` built on zod 4 is published, and is back in step with salsa's `package.json`.
- Updated dependencies [a1a7fc5]
- Updated dependencies [e1d052d]
- Updated dependencies [b4cd618]
- Updated dependencies [52b9691]
- Updated dependencies [9b328dc]
- Updated dependencies [05ec948]
- Updated dependencies [dd0b518]
- Updated dependencies [46bc80d]
  - @fnndsc/stratus@0.3.0
  - @fnndsc/menu@0.29.0
  - @fnndsc/chell@5.18.1
  - @fnndsc/calypso@0.26.2
  - @fnndsc/cumin@3.28.6

## 0.6.15

### Patch Changes

- Updated dependencies [0388f12]
- Updated dependencies [49ccdfd]
- Updated dependencies [49ccdfd]
- Updated dependencies [ca1ba5b]
- Updated dependencies [49501d4]
- Updated dependencies [49501d4]
- Updated dependencies [49501d4]
- Updated dependencies [14f8fc1]
- Updated dependencies [dcdc6cd]
- Updated dependencies [540b477]
  - @fnndsc/chell@5.17.0
  - @fnndsc/calypso@0.26.0
  - @fnndsc/menu@0.28.0
  - @fnndsc/cumin@3.28.4

## 0.6.14

### Patch Changes

- 5cdc0c8: ARGUS has a voice: every sound synthesized in the browser from a spectral model, and the trek bridge heard by rule.

  A cue is a compact spectral resynthesis of a reference clip (partial tracks and noise bands), played through Web Audio; no recording ships. The bank names a cue for each of the game's events and one computer beep for each of the bridge's pills: a pill that only opens, sets or answers beeps, a pill that does something is heard as the thing, and the alerts, hits, kills and docking are heard from what the engine shows and says. The frame's own four beeps go through the same voice; a deployment that keeps recordings of its own still hears them, because the porter now names its sounds folder's files at `sounds/index.json`. The audio pill is the one mute. The analysis tooling that makes a model from a clip is in `tools/trek-sound`.

  - @fnndsc/chell@5.16.5

## 0.6.13

### Patch Changes

- Updated dependencies [21649d1]
  - @fnndsc/menu@0.27.0
  - @fnndsc/calypso@0.25.0
  - @fnndsc/chell@5.16.4
  - @fnndsc/cumin@3.28.2

## 0.6.12

### Patch Changes

- Updated dependencies [c1ad144]
- Updated dependencies [5dadfdd]
- Updated dependencies [fb6813d]
  - @fnndsc/calypso@0.24.0
  - @fnndsc/chell@5.16.0
  - @fnndsc/menu@0.26.0
  - @fnndsc/cumin@3.27.19

## 0.6.11

### Patch Changes

- Updated dependencies [66f1956]
- Updated dependencies [66f1956]
  - @fnndsc/chell@5.15.0
  - @fnndsc/menu@0.25.0
  - @fnndsc/calypso@0.23.1
  - @fnndsc/cumin@3.27.17

## 0.6.10

### Patch Changes

- Updated dependencies [90b7688]
- Updated dependencies [554fd24]
- Updated dependencies [6bde343]
- Updated dependencies [7645d3c]
  - @fnndsc/calypso@0.23.0
  - @fnndsc/chell@5.14.0
  - @fnndsc/menu@0.24.0
  - @fnndsc/cumin@3.27.15

## 0.6.9

### Patch Changes

- Updated dependencies [c73c81b]
- Updated dependencies [1a2a0d0]
- Updated dependencies [0746967]
- Updated dependencies [0820af7]
  - @fnndsc/calypso@0.22.0
  - @fnndsc/menu@0.23.0
  - @fnndsc/chell@5.13.0
  - @fnndsc/cumin@3.27.14

## 0.6.8

### Patch Changes

- Updated dependencies [3c8d56a]
  - @fnndsc/calypso@0.21.0
  - @fnndsc/chell@5.12.1

## 0.6.7

### Patch Changes

- 639b840: ARGUS over a backend other than ChRIS shows the frame alone: files, the console and its own tiles (#985). Before it builds, ARGUS asks the daemon `GET /backend` (token-gated; porter adds the token behind a door) and installs the ChRIS composition only for ChRIS; an older daemon is ChRIS. What ChRIS owns in the page's markup carries `data-composition`, and a saved ChRIS preset falls back to home. The FILES tile's description is the composition's (ChRIS keeps its own words). The smoke stage `frame-alone` checks both sides.
- Updated dependencies [639b840]
- Updated dependencies [183aa7d]
- Updated dependencies [43000d3]
- Updated dependencies [e1085af]
- Updated dependencies [b9a83f1]
- Updated dependencies [27f3021]
- Updated dependencies [9116e97]
- Updated dependencies [0ac1bee]
- Updated dependencies [6752575]
  - @fnndsc/calypso@0.20.0
  - @fnndsc/menu@0.22.0
  - @fnndsc/chell@5.12.0
  - @fnndsc/cumin@3.27.11

## 0.6.6

### Patch Changes

- Updated dependencies [8d15909]
  - @fnndsc/menu@0.21.0
  - @fnndsc/calypso@0.19.10
  - @fnndsc/chell@5.11.4
  - @fnndsc/cumin@3.27.10

## 0.6.5

### Patch Changes

- Updated dependencies [5bb17f6]
  - @fnndsc/menu@0.20.0
  - @fnndsc/chell@5.11.3
  - @fnndsc/cumin@3.27.9
  - @fnndsc/calypso@0.19.9

## 0.6.4

### Patch Changes

- eb43996: The door and the daemon now say their version, through `porter --version` and `calypso --version` (or `-V`). porter prints its own version and the brasa, calypso and chell it would start sessions on; calypso prints its stack, as `chell --version` does.
- Updated dependencies [eb43996]
  - @fnndsc/calypso@0.19.8

## 0.6.3

### Patch Changes

- df34da0: A failed login now says what failed, instead of always blaming the credentials. An untrusted TLS certificate names the host, the code and `NODE_EXTRA_CA_CERTS`; an unreachable CUBE says so with the code; only CUBE refusing the login mentions the password. The same holds for token logins, `sudo`, and porter's login page.
- 563d788: porter installed from npm now starts instead of exiting silently. That covers its `porter` bin link, `npx porter` and `node_modules/.bin/porter`. It used to decide whether it was the program by checking that `argv[1]` ended in `porter.js`; it now compares real paths, as chell and calypso do.
- Updated dependencies [d3618fb]
- Updated dependencies [df34da0]
  - @fnndsc/chell@5.11.2
  - @fnndsc/cumin@3.27.7
  - @fnndsc/calypso@0.19.7

## 0.6.2

### Patch Changes

- 3538728: A restart now says why in plain words, naming the packages a stale daemon was behind. `Restarting a stale calypso daemon (brasa 0.31.5 → 0.33.0)` replaces "the old one is told why and ended"; RESTART reads `Restarting the calypso daemon, as asked`.

## 0.6.1

### Patch Changes

- 6325bc4: The door has a page to type a chell code at. `/device` puts a code field beside the username and password, as github.com/login/device does, and authorising a code also starts the user's session when none is up, so a first-ever `chell auth login` is followed by a `chell -c` that works.
- Updated dependencies [6325bc4]
  - @fnndsc/chell@5.11.1

## 0.6.0

### Minor Changes

- 5c16c65: The door takes a token as well as a password, so a script can come through without one. A human login can mint a named door token (a JSON login asking for one, or the browser authorising a chell by one-time code on the login page); the door keeps only its hash, with the name and the day it dies (`PORTER_TOKEN_DAYS`, 30 by default), and a script presents it as `Authorization: Bearer`. A session not up boots on the login it saved. Expired and unknown tokens are refused by name, and the journal says who came through by which token.
- 44c75f4: The porter's own command line lists, revokes and mints door tokens. `porter --tokens` shows user, name, minted, dies and last used; `porter --revoke <user> [<name>]` ends one or all of a user's; `porter --mint <user> --name <name>` mints one by the operator's hand, shown once, for a service identity or a hand-over. A running door notices a store changed under it on the token's next use, so a revocation takes effect without a restart.

### Patch Changes

- b4a7674: A holder can see and end their own door tokens. A token login answers whose token it was; `GET /auth/tokens` lists the identity's tokens by one of them and `DELETE /auth/token` revokes the token in hand, which is what `chell auth tokens` and `chell auth logout` call.
- Updated dependencies [b4a7674]
- Updated dependencies [8ae54c6]
- Updated dependencies [eea6238]
  - @fnndsc/chell@5.11.0

## 0.5.5

### Patch Changes

- 66bfa85: A login onto an older daemon restarts it the way the RESTART pill does. The old daemon is told why and waited out before the new one boots, so a terminal attaches to the new session rather than a port that is closing; and the door now reads the versions a berth carries, so a session restarted once is current and is not restarted again.

## 0.5.4

### Patch Changes

- 9f4c181: A login never lands on a kernel older than the door's. A session whose daemon still runs code from before the porter's last upgrade is ended at login and boots afresh on the way in, its saved state kept, so the first command you type is answered by the release that is installed.
- Updated dependencies [9f4c181]
  - @fnndsc/calypso@0.19.6

## 0.5.3

### Patch Changes

- a4aabb7: A word the porter entry does not know is refused by name instead of starting a second door. `porter --help` lists the words, `--sessions` says what `--status` says, and a restarted porter adopts the sessions it finds only once it holds its port.

## 0.5.2

### Patch Changes

- 5a0eef5: The package ships its release notes, so a session can say what changed. They are read from CHANGELOG.md at build into dist/notes.json.
- Updated dependencies [5a0eef5]
- Updated dependencies [5a0eef5]
- Updated dependencies [5a0eef5]
  - @fnndsc/calypso@0.19.4
  - @fnndsc/chell@5.10.3
  - @fnndsc/menu@0.19.0

## 0.5.1

### Patch Changes

- Updated dependencies [73c0087]
  - @fnndsc/menu@0.18.0
  - @fnndsc/calypso@0.19.2
  - @fnndsc/chell@5.10.1

## 0.5.0

### Minor Changes

- 33e4f1d: A session restarts from its own browser and stays logged in. Porter's new `POST /restart` (cookie-gated: only the cookie's own session) tells the old calypso daemon why, ends it, and boots a fresh one with chell's new `--saved-token` login, which uses the token the identity saved and refuses rather than come up offline. The browser follows the boot on the greeter; a refused saved token ends at the door with the reason. On SIGTERM the daemon sends `closing` (restart, end or stop) to every surface before it exits, and a remote chell prints why it went. `porter --end` leaves `end` as the reason.

### Patch Changes

- Updated dependencies [51315ec]
- Updated dependencies [33e4f1d]
- Updated dependencies [fe4b6b4]
  - @fnndsc/calypso@0.19.0
  - @fnndsc/menu@0.17.0
  - @fnndsc/chell@5.10.0

## 0.4.6

### Patch Changes

- Updated dependencies [685ed59]
  - @fnndsc/calypso@0.18.0
  - @fnndsc/menu@0.16.0
  - @fnndsc/chell@5.9.8

## 0.4.5

### Patch Changes

- Updated dependencies [2826f2b]
- Updated dependencies [c1cf57e]
- Updated dependencies [51da853]
  - @fnndsc/menu@0.15.0
  - @fnndsc/calypso@0.17.0
  - @fnndsc/chell@5.9.7

## 0.4.4

### Patch Changes

- 88437cc: A tab icon: the ChRIS mark on the page's own ground, for the surface and for the door.
- Updated dependencies [4864a34]
  - @fnndsc/menu@0.14.0
  - @fnndsc/calypso@0.16.10
  - @fnndsc/chell@5.9.6

## 0.4.3

### Patch Changes

- b5bb197: The greeter settles a boot row where it stands: the outcome of a `[PENDING]` or `[RETRY]` step replaces that row instead of appending beneath it.

## 0.4.2

### Patch Changes

- cbd71cc: A refused file read says why: the kernel names the status and reason (403 not yours to read, 404 no such file, 502 CUBE could not serve it), `/vfs` answers with them instead of 404 for everything, and an image pane that lost a slice reads the reason out. `porter --end <who>` ends one session so the next login boots on the current kernel.
- Updated dependencies [cbd71cc]
  - @fnndsc/calypso@0.16.9

## 0.4.1

### Patch Changes

- ef542cd: `PORTER_SOUNDS_DIR` actually answers: the mount hands the route `/sounds/press.mp3` with its leading slash, which the sound match did not allow, so every sound was proxied to the page's own. Route-level test added.

## 0.4.0

### Minor Changes

- c6d8161: `PORTER_SOUNDS_DIR`: a folder of sounds the porter serves in place of the page's own (`/s/<key>/sounds/<name>.mp3|wav|ogg`, bare names only), so a deployment's original LCARS beeps — never in a package — live outside the install and survive an upgrade.

## 0.3.5

### Patch Changes

- Updated dependencies [fbd3f0a]
- Updated dependencies [fbd3f0a]
  - @fnndsc/menu@0.13.0
  - @fnndsc/chell@5.9.5
  - @fnndsc/calypso@0.16.8

## 0.3.4

### Patch Changes

- Updated dependencies [f571a14]
- Updated dependencies [d1da8ac]
- Updated dependencies [0f9ae74]
- Updated dependencies [d8e160c]
  - @fnndsc/chell@5.9.4
  - @fnndsc/menu@0.12.0
  - @fnndsc/calypso@0.16.7

## 0.3.3

### Patch Changes

- 98b839f: A session whose daemon died is no longer proxied to the dead port: a login that boots a new daemon replaces the stale entry, and a mount whose daemon does not answer follows the session to its new berth or sends the browser to the door, instead of a bare 500 ECONNREFUSED.

## 0.3.2

### Patch Changes

- 05b9b41: porter: `porter --status` marks the pid on a gone row as stale. The berth outlives a daemon killed with -9, and the bare number read as a process the listing had just made.
  - @fnndsc/calypso@0.16.2

## 0.3.1

### Patch Changes

- Updated dependencies [dac2d96]
- Updated dependencies [dac2d96]
- Updated dependencies [50f8a4e]
- Updated dependencies [c82f514]
  - @fnndsc/chell@5.9.1
  - @fnndsc/menu@0.11.0
  - @fnndsc/calypso@0.16.1

## 0.3.0

### Minor Changes

- b58f4da: porter: published. `npm install -g @fnndsc/porter` brings the whole stack beneath it, and `PORTER_CUBE_URL=… porter` is the full login experience from one install. `@fnndsc/menu` is a declared dependency, since the greeter serves its brain and ANSI modules from where menu is installed.

### Patch Changes

- 2b18178: porter: `porter --status` asks for nothing but the state directory. It read the full configuration first and refused without `PORTER_CUBE_URL`, a fact a listing never uses.

## 0.2.0

### Minor Changes

- 3a8cd1b: A porter at the door: the mise display manager, slice 3 — the shape without the door.

  `apps/porter` logs an operator into one CUBE, trades the password for a token, starts or joins that identity's calypso (`chell --daemon --auth-token-stdin`, the token on stdin, four directories of its own under the porter's state) and mounts the session at `/s/<key>/`: page, assets, `/vfs` and the WebSocket wire proxied to the daemon on loopback with the attach token added by the porter, so the browser holds none. `GET /boot/<key>` streams the session's boot as server-sent events, one per line the daemon wrote, replayed for a late attacher. `POST /sessions` re-checks the password at CUBE every time, even when the session is up.

  calypso: the attach token may ride the upgrade URL (`?token=`), the way `/vfs?token=` already does, so a front that holds the token for a browser can put it on the proxied upgrade and the page attaches with an empty one; and `berth_pathIn(runtimeDir, identity)` names a berth under a runtime directory that is not the process's own.

  No cookie yet: this porter binds loopback. The door — login page, cookie, LOG OUT — is the next slice.

- 4ee180c: A session outlives its door: the porter's lifecycle.

  porter: a restarted porter adopts the sessions its predecessor started, from their berths under the state directory, rather than starting rivals. Idle sessions — no wire open, nothing through the door for `PORTER_IDLE_HOURS` (a day, like the cookie) — are ended by a sweep every minute: the process only; the state directory stays and the next login boots warm. `porter --status` lists the state directory's sessions and whether each answers. `deploy/` carries a systemd unit (a `porter` user, `KillMode=process` so a stopped door keeps its sessions), an env file example, and a Caddyfile for TLS in front. Boot lines kept per session are capped at 2000.

  calypso: a berth records the daemon's pid, so a host that did not start a daemon can still end it.

  chell: a daemon off a TTY tolerates EPIPE on its stdout and stderr — the porter that started it may stop first, and a session outlives its door.

- 21f8d21: The door itself: the porter logs a browser in and argus leaves by the door it came in.

  porter: `GET /login` asks for a username and a password; `POST /login` (form or JSON) trades the password for a CUBE token, starts or joins the session, sets a signed HttpOnly SameSite=Lax cookie naming it (Secure behind TLS, a day long by default) and sends the browser to `/s/<key>/?door`. The cookie gates the boot stream, the mount and the wire: a browser reaches only the session its cookie names; without it, the door (302), a refusal (401) or a dropped upgrade. `POST /logout` clears the cookie and leaves the session running. `PORTER_SECRET` signs the cookie; given none, one is made up per start and said so.

  argus: a LOG OUT pill beside AUDIO and the theme, in the frame's hue, standing only on a page that came through a door; pressed, it tells the door to forget this browser and goes to the door's login. The session is not touched. Law: a-surface-leaves-by-the-door-it-came-in.

- 1c169d7: The greeter: the door answers at once, and a boot is watched rather than waited for.

  porter: `POST /login` no longer holds the browser for a cold boot. A session already up is entered directly; one that must boot sends the browser to `/greet/<key>`, where the mise brain wakes — the same frames a terminal boot draws, paced by the page — and the daemon's boot rows arrive beneath it as they are written, ANSI and all, from the boot stream. `ready` rests the brain and hands the browser to the session; `failed` says why and offers the door again. The login page wears the same shell with the brain at rest. The porter serves the two modules it draws with from the installed wire package (`/greeter/brain.js`, `/greeter/ansi.js`); a booting identity is pending in the registry and reaches its mount only when its berth answers.

  menu: `@fnndsc/menu/ansi` — the ANSI-to-HTML converter and the console palette, moved from the ARGUS console so a browser greeter renders a boot the way the console renders a transcript; argus keeps the DOM half and re-exports the rest.

### Patch Changes

- Updated dependencies [d1a1c0d]
- Updated dependencies [3a8cd1b]
- Updated dependencies [1bdf876]
- Updated dependencies [4ee180c]
- Updated dependencies [c1178a0]
- Updated dependencies [5b520c7]
- Updated dependencies [810f3ba]
- Updated dependencies [7bba167]
  - @fnndsc/calypso@0.16.0
  - @fnndsc/chell@5.9.0
