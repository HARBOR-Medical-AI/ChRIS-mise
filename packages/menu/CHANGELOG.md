# @fnndsc/menu

## 0.48.0

### Minor Changes

- c07dc35: A feed with a cancelled job no longer reads as finished successfully, and says how many were cancelled and why. ChRIS cancels a job itself when it cannot start it, and a feed that lost some that way read `finishedSuccessfully`. It now reads `cancelled` in `proc feeds`, `feed tree`, `expect`, the runs list and the prompt's notes. `proc stat` and `feed tree` give the count and ChRIS's reason, a waited run names it, and in ARGUS the bar over an open feed and the facts of the job do the same.
- 48e99b5: See how full the disks of a VM or a cluster are with `df` in a stratus session. A VM shows its system and data disks with what Docker keeps on each; a cluster shows its volume claims and its nodes' own disks. `df -h store` reads one.

  A ChRIS deploy on a VM now ends by removing the images it replaced, berth images included, and the build cache: left behind, they filled a VM's system disk. A new VM keeps Docker's images on its data disk, and Docker there waits for that disk to be mounted.

- 94991ae: Find series by what they are called, across every study in ChRIS, and gather a cohort from the list. IMAGING STUDIES has a SERIES list beside STUDIES: type a word such as `mprage`, press GATHER on the series you want, and READ to see one in its study. On the console, `pacs series mprage` lists them, and `gather add @SER2,5` or `pacs series mprage | grep -i sag | gather add` picks from the list. The files of one series are now listed by `pacs images <folder>`.
- 491e345: List the imaging studies already in ChRIS, the latest first, without asking a PACS. The command is `pacs studies`; words after it narrow the list (`pacs studies brain mr`), and `--limit` says how many to show. The first use reads the latest studies and goes on to older ones behind the prompt; after that only new arrivals are asked for. The list is kept for each person in a file only they can read.
- 974946f: An imaging study opens in about two seconds instead of twenty or more, because ChRIS is asked about it once. `pacs study` shows a study's series and the same patient's other studies; `--look` also counts each series' images. `pacs series` lists one series' images in scrolling order. A path that may pass through links is also found faster, since its folders are asked about together, and a path among the imaging series is not asked about at all.

  Reading ahead (the index of jobs, what each feed holds, older studies) now gives way while a study is being opened, and a feed read that runs out of time stops asking ChRIS instead of going on behind. `pacs studies`, `pacs study` and `pacs series` run beside other lines instead of taking turns with them, and an image of a series just listed is fetched without listing its folder again.

## 0.47.0

### Minor Changes

- b670db3: A script's status says whether a new account's password is saved or will be asked. `scriptParams_read` gives a script's settings with the comment above each. A line printed with its values quotes any that need it.
- 6522490: People can sign in to a ChRIS on a cluster at an address of your own, with a certificate browsers trust.

  `chris deploy <name> --on <cluster> --porter-host <address>` sets it and the ChRIS keeps it. ARGUS has SIGN-IN ADDRESS on a new Trusted Domain, on CHRIS before its first deploy, and on CHRIS once it is up, with the DNS record to add.

  A deploy on a cluster adds that record itself when the domain is at GoDaddy and this host holds its key (`~/.config/stratus/godaddy`). It asks first, or takes `--yes` in a script.

  A deploy on a cluster says what it is doing: its jobs are listed on CHRIS, with the one that is running and what it waits for, such as Let's Encrypt checking the addresses.

## 0.46.1

### Patch Changes

- 3ba1be7: Read why a session has no terminal. The console told everyone to install python, make and g++, even where the terminal was turned off on purpose. It now says which it is, and what still works.

## 0.46.0

### Minor Changes

- 62c4be4: Get a terminal and a private folder of your own when you sign in to a ChRIS on a cluster. Each person's session runs in its own pod, which reaches CUBE and the internet but no other person's, and files are kept in the cluster's shared file store. A ChRIS deployed earlier is offered ADD BERTHS, and `chris deploy --berths off` goes without them.
- d07f5bf: Put a PACS beside ChRIS on an OpenShift cluster: Orthanc, PFDCM and oxidicom. Choose COMPLETE for PROFILE on the TD controller's CHRIS, or type `chris deploy --profile complete`. Orthanc asks for a login, and is reached from inside the cluster only; the deploy's smoke test sends one made-up image from Orthanc to CUBE. A cluster's ChRIS now goes up with the chart fnndsc/chris 1.3.0, which runs pfcon 7.0.0.
- 96952eb: Sign in to a ChRIS on a cluster from a browser: every deploy there now installs the web interface beside CUBE. OPEN CHRIS leads to it, the deploy's smoke test signs in through it, and a ChRIS deployed earlier is offered ADD WEB INTERFACE. Sessions on a cluster share one pod, so they have no terminal and start no programs there.
- c1f1134: Add, change and delete the users of a ChRIS on an OpenShift cluster. The TD controller's CHRIS view does it, as do `chris user` and `chris passwd`. `chris status` lists a cluster's ChRIS with its accounts. The deploy's card no longer says STOPPED in the pause between two steps, and RUNNING names the step it is on.
- e44519d: See each part of ChRIS start while it is deployed on a cluster: Orthanc, PFDCM, oxidicom, CUBE and the rest. A deploy also waits until no older pod is left before it calls a part running, starts oxidicom again when RabbitMQ restarted after it, and after a failed smoke test goes on from the deploy, which puts right what the test found. ADD USER offers the groups CUBE holds as buttons, a step that has not started says PENDING, and the admin of a cluster's ChRIS gets its groups and home folder.
- 2536b03: Choose where Orthanc keeps its studies on a cluster: with CUBE's files, or on a disk of its own. On the TD controller's CHRIS, COMPLETE brings ORTHANC STORAGE; in a line it is `chris deploy --studies shared` or `--studies <GiB>`. Sharing is the default and has no size; a disk of its own can grow later and never shrinks. Where ChRIS's files are on a file store, DATA now says that it grows as files arrive instead of showing a size.
- 7270c14: The cluster screen now shows a route map from sizing to an open ChRIS, and one card with what to do next. Press a stop to see its steps. The card deploys ChRIS on a finished cluster and resumes a build or a deploy that stopped. CHRIS sets the name, address and certificate. The screen works on a phone.

  ChRIS deploys now show each phase as it moves, a deploy whose session ended says so, and the script + NEW runs no longer stops when a cluster passes more than ten checks.

### Patch Changes

- f541ca6: A Trusted Domain shows what it will cost once built until billing starts, at the same price BUILD asks with.

## 0.45.0

### Minor Changes

- 685b053: Trusted Domains now read RUNNING or TORN DOWN, in place of BUILT, UP, SERVING and GONE. A VM busy with a command reads BUSY. The BUILT HERE badge is gone; only FOUND and ADOPTED clusters wear one.
- 8c40745: A ChRIS on a cluster answers at a public name the operator chooses, with a Let's Encrypt certificate browsers trust.

  `chris deploy <name> --on <cluster> --cube-host <fqdn>` puts CUBE at that name instead of `cube.apps.<cluster>.<zone>`, kept with the ChRIS so a redeploy keeps it and a redeploy with another changes it (one label names a host under the cluster's apps domain). A name in the cluster's own OCI zone gets its A record from stratus; a name outside it, such as `blt.chrisproject.org` at GoDaddy, gets none: the deploy says the CNAME the operator adds and reads public DNS for it. `--acme-email <address>` asks for a certificate for that name from Let's Encrypt (`--issuer staging` for a trial, `production` by default): the deploy installs the cert-manager Operator for Red Hat OpenShift through a Subscription, both Let's Encrypt ClusterIssuers solving HTTP-01 through the router, and CUBE's Certificate, waits for public DNS to give the name the cluster's address, and points the chart's Route at the certificate's secret with `spec.tls.externalCertificate`. After the rollout it checks the name resolves to the cluster and serves a certificate the router's CA did not sign. The menu adds `--cube-host`, `--acme-email` and `--issuer` to `chris deploy`'s value options.

- 78f1ba5: A CUBE account can be deleted on a VM or a cluster: `chris user rm <name>` lists what goes with it, then asks.

  The account is deleted in CUBE's container with CUBE's own user model (on a cluster, CUBE's server pod), the program on stdin. The same program first reads, read-only, what Django's delete would take with it: feeds (named, the first ten), plugin instances, files with uploads and PACS files, folders, group memberships, tokens and any other row by its model. `--force` skips only the question. The admin `chris`, superusers, staff, members of CUBE's admin group and an account CUBE does not hold are always refused. It needs MANAGE: `chris user rm` joins the acting verbs, and its question carries the purpose `stratus.chris.user.remove`, whose yes destroys.

- baf959b: An OpenShift cluster stratus builds installs in FIPS mode by default; `cluster new --fips off` turns it off before the build.

  The spec carries `fips: on|off` beside `family:`, and the build's `cluster` step sets the installer's install-config override `{"fips":true}` when it is on. FIPS is set at install: once the installer has made the cluster, `cluster new` refuses another FIPS and says a change means a rebuild. A kept spec without the line, and a cluster found in the tenancy, read as FIPS off. The cluster spec model in menu carries `fips`. On the TD controller's SIZE, a pill at the end of the TIER row reads `FIPS: ON` (green) and a press turns it `FIPS: OFF` (orange) and back, BUILD's line then carrying `--fips off`; a standing cluster shows its FIPS read-only on SIZE and OVERVIEW.

- 1961e73: One activity contract for work under way: its words, its clock text and its one three-minute stale rule.

  The stale rule holds for followed work too. `activity.ts` adds `Activity`, `activity_derive`, `activity_segment`, `elapsed_text`, `span_text`, `age_text`, `wallClock_text`, and adapters from progress events and the index warm-up. `CLUSTER_TEARDOWN_STEPS` is the one list of a cluster's teardown steps, and a teardown step may carry `waiting`.

- 71a8863: A screen can now show why a new cluster cannot have FIPS on: `cluster size` carries the reason (`fipsRefused`).
- 311ba50: The prompt contract carries the /proc index's retry, its unit (feeds), and what of it is on disk.

  `procWarmup` gains optional `unit` (`'jobs' | 'feeds'`) and `retry` (`attempt`, `error`, `nextAt`), and the prompt context an optional `procOnDisk` (`bytes`, `feeds`, `writtenAt`); an older daemon still parses. `procOnDisk_format` is the one on-disk line every surface draws: `1.3 MB · 5,035 feeds · 15:38`.

- ad19ee4: A cluster's step may carry `waiting`: what it waits on while it runs, in a line.
- 56ab9f8: Every cluster's workers now join once its control plane is installed, and `cluster grow` adds workers to a cluster.

  The control plane installs alone, one node or three, with the cluster's stack at compute count 0. The build's new `workers` step then adds the spec's workers as day-2 workers, so `cluster new solo --plane 1x8/24 --workers 1x4/40` (COMPACT), `--workers 2x4/40` (BASIC) and `--plane 3x8/24 --workers 3x4/40` (STANDARD) are built by one mechanism. The step imports the installed cluster at the Assisted Installer as a day-2 cluster with its own discovery image, makes the machines with Oracle's pinned `add-nodes` stack (wired into the apps load balancer's ingress backends), installs each host, approves each new node's two certificate signing requests by name, and is done when every node is Ready; `workers.json` keeps its progress so a rerun repeats nothing. `cluster grow <name> --workers N` raises the spec's worker count, asks with the cost of the workers it adds, and runs that same step and `verify` again; it never removes a worker. A cluster installed earlier with its workers keeps them, and grow adds beyond them. `cluster plan` prices the day-2 workers, `verify` counts them, the OCI preflight no longer refuses workers, and a teardown removes their stacks, images and day-2 records first. The menu adds `cluster grow` to the acting verbs and the `stratus.cluster.workers.bill` question.

- 8155671: A stratus session has a home of its own, `/home/<user>`, holding the person's scripts and the host's records.

  `cd` alone and `~` land in `/home/<user>` on the daemon's host, and a new session starts there, connected or not. `~/scripts/` is the script library's own folder, the same one `/scripts/mine` shows. `~/vms/`, `~/clusters/` and `~/chris/` hold one read-only file per record this host keeps, whose text is what `vm status`, `cluster status` and `chris status` show of it from the record; secrets never appear, and a write there is refused. `tenant.mise` moves from the tenancy's `clusters/` to the home, so `play ~/tenant.mise` still finds it. The prompt context carries `home`, the session's home directory, from both the stratus and the ChRIS backend.

- 1cbf984: A stratus session declares hosts it did not build and finds the CUBEs running on them, read-only.

  `host new <name> --ssh <user>@<address> [--key <file>]` declares a lab server or workstation reached over ssh, and `host new <name> --local` the machine the session runs on; `host forget <name>` drops the record and never touches the host. `host status` reads each host: whether it answers, its container engine (Docker or Podman) and version, and every CUBE running there with its version, its address and whether it answers HTTP, with no credential sent. A CUBE found this way was not deployed by stratus: no secret is held for it and no verb changes it. `chris status` lists it marked found, `~/hosts/<name>` holds each host's record, and `@fnndsc/menu` carries the `stratus.hosts` model and a `found` list on `stratus.chris.status`. The fake cloud's hosts answer as a lab box running miniChRIS.

- 5349c0e: The discovery image copy now says how far it has come (`210 of 1,100 MB · 270 KB/s`), so a build never looks stalled.

  The `iso` step reports as its bytes move: the step's detail at most every five seconds, and a log line on each twentieth of the image and at least once a minute. ARGUS draws the line on the iso tile and the count on the running BUILD pill (`BUILD · RUNNING · ISO · 210 OF 1,100 MB`), and neither reads LAST HEARD while reports arrive. A cluster's step carries the count as `progress`, and menu's activity contract says it in words (`progress_text`).

- ee1c89a: SIZE offers tiers to start from, says what each block of levers sizes, and marks Red Hat's minimum and the suggestion.

  The cluster controller's SIZE opens a new cluster on STANDARD (3 control-plane nodes of 8 vCPU and 24 GiB, 3 workers of 4 vCPU and 40 GiB), its values in the levers. Pressing a tier sets the levers; moving any lever turns the tier to CUSTOM. COMPACT and BASIC, one control-plane node with one or two workers, are shown greyed until stratus builds a one-node control plane. Each tier's line gives its shape, its rate from the price list and what it holds. `cluster new` now refuses a control-plane node under 4 vCPU and 16 GiB, or a worker under 2 vCPU and 8 GiB, Red Hat's minimums, the same numbers SIZE marks.

- a7c62e3: porter runs in a stratus-only, local-only mode (`porter --tug`): this machine's stratus session, behind a one-time link.

  tug binds loopback only (port 4182 by default, any other address refused) and serves none of porter's ChRIS routes. The address it prints carries a one-time pass, taken on first load for an HttpOnly, SameSite=Strict `tug_session` cookie, after which the browser is sent on with the pass gone; a second use is refused. Every request must name tug's loopback address in its Host, and its Origin when it says one. Running tug again while one is up prints a fresh address for that one. The session runs on this account's own credentials (`~/.oci/config` when present), starts read-only, and is raised to MANAGE by a confirmation: calypso takes a local door (`CALYPSO_ELEVATION_CONFIRM`) and says `elevationBy: "confirm"` at attach, and ARGUS's door to MANAGE says THIS NEEDS MANAGE MODE at both doors, what the line does, and how to switch: the ChRIS password at a porter, no password at tug; SWITCH TO MANAGE and CANCEL. The session's stratus records are the operator's own (`$XDG_STATE_HOME/stratus`). A stratus session entered at `?land=domains` opens on TRUSTED DOMAINS. porter's ChRIS mode is unchanged.

### Patch Changes

- 9da46ca: A Trusted Domain's actions now sit in one row that is always in view, and its cost is in the body for every state. BUILD AGAIN opens on the torn-down cluster's own spec even before prices are read; an unbuilt spec can be resized on SIZE; FIPS on a rebuild can go back on. MODE and CONDITION are readouts, not pills; the run's view is called PROGRESS; KILL is never dropped while the build is followed. A torn-down cluster's cost names the file system its teardown kept.
- c8c08c2: A cluster that was torn down can be built again under the same name. `cluster new <name>` on a torn-down cluster writes a new record and spec, with FIPS off. The build mounts the file system the teardown kept. The last state is saved beside the new one as `torn-down-<when>.json`. In ARGUS, a torn-down cluster now shows a BUILD AGAIN button. It opens the SIZE screen with everything as it was: the sizes, FIPS and the CUBE address. You can change anything there, then press BUILD.

## 0.44.0

### Minor Changes

- 1c4b6a5: ChRIS goes on a built OpenShift cluster with its own name: chris deploy <name> --on <cluster> --profile minimal. The run deploys the chart, seeds it and runs the smoke journey as one task, and a failure resumes at the phase that failed. A first deploy asks; a replay that changes nothing asks nothing. The ChRIS's record and secrets, the chart's admin password among them, are kept under its name on the host and in the tenancy's vault (mise-chris-<name>). cluster build now ends at verify, and a cluster reads SERVING once a ChRIS on it passes its smoke journey. In menu, a cluster's summary lists the ChRIS on it (name, address, condition, phases), a ChRIS plan can name its target, and chris deploy takes --on as a value option.

## 0.43.0

### Minor Changes

- a962fb5: A torn-down cluster with nothing left but what is kept on purpose reads retired; one with more left reads its leftovers. `cluster keep <name> dns buckets` names what is kept, in the tenancy beside the cluster's lock so every host reads it. A VM whose teardown kept only its data reads retired too.

### Patch Changes

- 65a708f: A stratus folder (a region, a limit, a shape, a compartment) opens and selects in the files pane like any folder. The engine marks each listed item with whether its backend says it holds other items, and ARGUS reads that mark instead of its own list of folder types.

## 0.42.0

### Minor Changes

- 4f6862c: A teardown asks its name typed back, and a cluster build wears YES · BILL, by what the question is for, not its words.

  Rewording a stratus question no longer changes how a screen offers its answer. `vm teardown`, `net build`, `net teardown`, `cluster teardown` and the three questions of `cluster build` (what it makes before billing, resuming a billing build, starting billing) each carry a purpose and the name of what they act on; `repl_question` takes the same `about` its siblings take. `STRATUS_PROMPTS` in `@fnndsc/menu` says what a yes to each does (destroys, bills, acts) and which name is typed back; the script screen's strip and the TD controller's read it, and their patterns over the words are gone. A network built now reads in the plain tone (nothing a network is made of bills), and the question that makes a cluster's free things before billing reads YES, not YES · BILL.

- 4f6862c: A READ session holds exactly what the engine refuses: `vm keep` and `chris plugin sync` no longer stand as if they ran.

  Which stratus lines act outside this host was said twice: by a pattern in ARGUS and by a check inside each verb, and the two had drifted. Both now read one list in `@fnndsc/menu`, `STRATUS_ACTING_VERBS`, with `stratusLine_acts`. Each stratus verb that refuses in READ asks `tierRefusal_get` by its name in that list, so a verb missing from it does not compile; the refusal reads as before.

- 616b812: A session no longer starts docker, or reads a key file or a checkout, on its host unless its operator granted that tier.

  How: a new surface capability, `engineProcesses`, is true for a person's own local shell and, for a daemon, only with the `shell` tier of host control; an attached surface cannot raise it. `plugin add` of an image gives salsa a docker runner only then, and salsa starts none on its own (`plugin_add`'s runner is optional; chili's own command line trusts docker for its process with `hostDocker_trust`). `--ssh-key-file` and `cluster adopt --from` are refused without the `files` tier before the path is touched. `scripts add` and `scripts pull` (git), `vm shell` (ssh-keygen and its session) and chili's `path scan --mermaid`/`--save` and `man doc --browser` need the `shell` tier too; a session without it still lists, opens and plays scripts already there. chili's command is now `dist/bin.js`: importing chili runs nothing. The refusals (`hostDisk_refusal`, `hostProcess_refusal`, `hostTasks_refusal`) now live in `@fnndsc/brasa`'s `core/hostGate`; `lint:hostgate` lists every engine source that imports `fs` or `child_process` with its reason.

- 6401a32: A machine's build, a password set from its row and a PACS export follow what the session says happened.

  None of them reads the words a line prints any more.

  How: four places in ARGUS decided from wording. A VM build now sends a step event as each of its tasks begins and ends (`stratus.vm.step`: the machine, the step, begun, done or failed, and a plan's counts), and the VM controller draws the run from those, taking only the events of the line it sent itself. A question carries the id of the line that raised it and, where its command names them, what it is for and about (`purpose`, `subject`; `repl_confirm` and `repl_questionHidden` take them): the controller answers a password question from its row only when the question is that row's own line's, for that machine and account, named for that purpose and of the kind expected, and offers YES and NO when a question wants a yes or a no. A line is read as declined from the `line.declined` model and as failed from the session's own error. `pacs query --csv-to` names the file it wrote in its answer's model (`written`), and the PACS pane shows WROTE from that. `desktop load` and `desktop save` act on whether the session did what was asked. A daemon or a surface from before this still works: the new fields are optional, and a question that names nothing is the operator's to answer.

- 1fae4d9: A chell attached to a session runs a host command, pipeline segment or editor only when the line it sent asked for it. Each `shell`, `pipe` and `edit` request now names the asking line (`lineId`, the surface's own id), and chell runs it only against what that line asked for, read before it was sent by the engine's own routing (`lineHostOperations_read` in brasa): a `!` line its command, a later pipeline segment that is not a builtin exactly as typed, grep's and `command`'s delegated host lines, an `edit <file>` line one edit of that file as typed, and a `!` on the session's own pseudo-terminal the hand-over of this terminal (refused back to the session otherwise, which stops the program). Each grant is spent once and retired with the line, a cancel or the connection's close. A request with no line, for another line or connection, or for anything else runs nothing and says why. Lines chell cannot read that from (lists, captures, redirects, background lines, references or patterns the session expands) ask for nothing here. A delivered file must also come from a source the line named, matched against the root the session resolved (new `source` on `deliver`), each local place once. Pipeline routing follows the words the session lists at attach (`engineCommands`). The daemon refuses at its own side a host command or pipeline segment for a line another surface sent (a browser holding a terminal's line). What no grant covers is put to the person on chell's own terminal (`y`, `l` for the rest of the line, `r`, or `allow all` for the connection), with the session's output held while the question is open; with no terminal it is refused. `chell --remote --allow-host-requests` lets the session run anything it asks on this machine for that connection without asking. A session of an earlier release sends no line id, so its requests are offered only `y`, once, while one line runs.
- cb3de69: A file, folder or name with a quote, a dollar sign or a semicolon in it is acted on as itself by every button and form.

  How: `@fnndsc/menu` gains the one way a surface writes a value into a line for the mise shell: `arg_quote` (single quotes, in which the shell takes every character literally), `word_write` and `path_write` (bare when the value is one plain word, quoted otherwise), `path_quote`, `home_path` (the tilde outside the quotes), and `line_split` and `script_lines` to read such lines back. ARGUS's buttons and forms wrote paths in bare double quotes, in which the shell still expands `$NAME`, or not quoted at all; all of them now go through these. A line shown in the console therefore reads `cd '/home/u/my folder'` where it read `cd "/home/u/my folder"`. ARGUS's own verbs (`file`, `pane`, `desktop`, a saved view) honour the same quotes, so a view can name a folder with a space in it, and a view from elsewhere is judged by the allow-list on the same words that would run. A run line's `;` and `--` inside a quoted value are no longer taken for the line's own.

- bc7547c: An empty or relative XDG folder variable no longer puts caches and state beside the working folder.

  `@fnndsc/fond` exports `xdgDir_resolve(kind, env, home)`: the XDG variable for `config`, `state`, `cache` or `data` when it is set to an absolute path, else the folder under the home; cumin's caches and config, salsa's pipeline packages, stratus's records and scripts, brasa's runner and query records, chell's settings (on Linux; macOS and Windows keep their own folders), door file and history all use it. It also exports `home_expand` (`~` and `~/…` made the home folder), which stratus uses; porter makes a credential path absolute over it, so a `~name` path is no longer read as the home folder. Porter's state root and its berth layout are calypso's (`@fnndsc/calypso/berth` exports `porterStateRoot_resolve`, `porterSessionRuntime_path` and `berthFolder_pathIn`): an empty `PORTER_STATE_DIR` is unset and a trailing `/` is dropped, the same in porter and in calypso's berth scan; porter's `porterStateDir_resolve` is removed. The names one mise program hands another are `@fnndsc/menu`'s (`ATTACH_TOKEN_ENV`, `TERMINAL_ID_ENV`, `CONSOLE_ENV`, `HOST_CONTROL_ENV`, `DOOR_HOST_ENV`, `BERTH_ANCHORS_ENV`, `BERTH_OUTGOING_ENV`, `BERTH_IMAGE_ENV`); calypso and chell no longer export `ATTACH_TOKEN_ENV`, chell no longer exports `DOOR_HOST_ENV`, brasa no longer exports `URL_DOOR_ENV`, `BERTH_ANCHORS_ENV` or `BERTH_OUTGOING_ENV`. The stratus→porter deploy contract is menu's too (`PORTER_ENV_NAMES`, `BERTH_LAUNCHER_ENV_NAMES`, `PORTER_DEFAULT_PORT`, `BERTH_LAUNCHER_SECRET_FILE`, `BERTH_POLICY_FILE`), so a renamed variable does not compile on one side only; stratus no longer exports `PORTER_PORT` and porter's `PORTER_DEFAULT_PORT` is menu's. The daemon's settings a porter passes through to a session are calypso's list (`@fnndsc/calypso/settings`: `OPERATOR_SETTINGS_ENV`, with the elevation door's names), so a new setting is not stripped. `@fnndsc/menu` exports `bytes_format`, which the DICOM readout and the image bar share; brasa no longer exports its own. In ARGUS every pane finds its template's parts with one finder (`pane_find`), and the roster, a feed's facts and the files pane share one compact size form.

  Nothing is migrated. A setup that ran with an empty `PORTER_STATE_DIR`, or an empty or relative `XDG_CONFIG_HOME`, `XDG_STATE_HOME`, `XDG_CACHE_HOME` or `XDG_DATA_HOME`, kept its caches, records and porter state beside the working folder; it now reads and writes under the home (`~/.local/state/porter`, `~/.local/state/…`, `~/.cache/…`, `~/.config/…`) and finds none of what was left behind. Move those folders, or set the variables explicitly to absolute paths. A relative `PORTER_STATE_DIR` is still taken as given.

- 2691e29: ARGUS reads listings, a feed's access and tags, runs and games by their shape, keeping the good rows of a mixed answer.

  Eleven places took an answer's model as whatever they expected it to be. Each now reads it through a schema in `@fnndsc/menu` (`fsListings_read`, `elements_read` and the shapes beside them), element by element where a list is read: a malformed block, entry or row is left out and named, the rest kept, and an answer of the wrong shape reads as none instead of failing later.

- 569270b: stratus no longer reads harbor-oci checkouts: `cluster adopt --from`, `stratus --cluster` and `vm keep` are gone.

  - `cluster adopt <name>` keeps a cluster the tenancy holds by its `mise-cluster` tag, as before; `--from <checkout>` and `--stack-compartment` are removed, and a cluster folder from a checkout is no longer listed.
  - `stratus --cluster <name>=<checkout>` is refused as an unknown option.
  - `vm keep <name>` is removed: a VM build and a ChRIS deploy keep a VM's secrets in the tenancy as they go. A VM whose key the tenancy lacks reads `keyless` until a `vm build` or `chris deploy` from the host that holds the key keeps it there.
  - `@fnndsc/menu`: a cluster summary's `origin` is `built`, `adopted` or `found` (`checkout` is gone; an older daemon's `checkout` reads as no origin, the cluster kept), and `vm keep` is no longer one of `STRATUS_ACTING_VERBS`.
  - ARGUS draws no CHECKOUT badge and no "read from a checkout" note.
  - ARGUS no longer looks for a token handed over a reload: nothing has kept one since a refused attach retries on the same page.

- 26419a8: A double-quoted word is read as the kernel reads it, and a PACS answer can say that its table's write was unconfirmed.

  Inside double quotes a backslash drops before `$`, a backquote, `"`, `\` and a newline, and stays before anything else. `writeUnconfirmed` on a `pacs.query` model names where a table was sent when the write was not seen to finish.

- 2f75ae6: Internal: the DICOM modality codes are one closed set, `PACS_MODALITIES` with `modality_isKnown`.

  A screen-safe answer shows a modality only when it is one of them.

- 346dc21: One grammar reads terminal escapes everywhere: a code cut across two writes or an OSC link no longer leaks into words.

  `@fnndsc/menu` holds the escape grammar, one ECMA-48 state machine: CSI and its one-byte C1 form, OSC to BEL or either ST, DCS, SOS, PM and APC to either ST, charset and two-byte escapes, CAN and SUB aborting, a long string control discarded with bounded memory, its kept payload counted in the UTF-8 bytes of whole characters. An SGR's `:` subparameters keep their structure, so `38:2::255:0:0` draws red and `4:0` ends an underline (`4:2`–`4:5` draw double, curly, dotted and dashed ones); a character cut between a surrogate pair's halves, or with a sequence between them, is handed over whole; chell's row counter counts what the terminal is actually handed; a byte stream keeps a leading U+FEFF as the string face does. It reads a whole text (`ansi_strip`, `ansi_width`, `ansi_present`, `ansi_tokenize`, and `ansi_renderHtml` rebuilt on it) or a stream (`AnsiTokenizer` for typed tokens, `AnsiPlainStream` for words, from strings or UTF-8 bytes), and a text reads the same however it was cut; `textChunkings_list` and `byteChunkings_list` give a stream reader's tests the cuts. It also states the terminal state mark (`TERMINAL_STATE_OSC`, `TerminalState`, `terminalState_render`, `terminalState_parse`, `terminalState_isRunning`) that chell writes and ARGUS reads. The engine's pipe and tee boundary, a joblet's log (each channel its own stream), `ls`, `lolcat`, the notes, stratus's plugin rows, the daemon face's and console cage's log (each stream read on its own onto the one screen line, the line not yet ended replayed at the final handover), chell's row counter (a cursor save and restore read where they stand, wraps as an autowrapping terminal makes them) and widths, porter's boot rows and a stopped berth's last words (read from the engine's frames in order, each stream decoded whole), chili's widths, and ARGUS's readings, script and TD screens, trek bridge and console stream all use it. brasa no longer exports `ansi_strip`, and ARGUS's `answerModel` no longer exports `ansi_strip` (take menu's). A listing look (`ListingLook`, `@fnndsc/fond`) now measures its own coloured names (`name_width`), so fond reads no escape itself. A colour set on one line of the ARGUS console now goes on into the next, as on a terminal. `npm run lint:seam` refuses an escape pattern outside menu's grammar, and an inline comment cannot excuse one.

- 17ca76b: The mise shell's line grammar, word rule and shared vocabularies have one owner, `@fnndsc/menu`.

  `@fnndsc/menu` exports the line grammar (`line_scan`, `quoteOpen_find`, `backslash_escapesNext`, `commandList_parse`, `line_commands`, `options_bind`, with `LinePiece`, `OpenQuote`, `LineOperator`, `ListCommand`, `ListCondition`, `OptionShape`, `BoundOptions`); brasa's engine, chell's history, ARGUS's run line and `stratusLine_acts` all read lines by it. `stratusLine_acts` now asks whether any command of a compound line (`;`, `&&`, `||`, `|`) acts, binds option values as the engine does (`--compute --plan` gives `--compute` the value `--plan`; `--` ends the options), and `STRATUS_VALUE_OPTIONS` names the value options of `chris deploy` and `play`. The options whose value is a secret are menu's (`SECRET_LONG_OPTIONS`, `PASSWORD_VERBS`, `secretOptions_list`); brasa marks those declarations `secret: true`, chell's history redacts by the list (now `auth -p` too) and the argv guard reads it. The DAG node statuses that are live and settled (`DAG_LIVE_STATUSES`, `DAG_SETTLED_STATUSES`, `dagStatus_isLive`, `dagStatus_isSettled`), the feed-path grammar (`feedId_parse`, `feedRef_parse`, `feedPath_isData`, `feedProc_path`, `feedData_path`) and stratus's field grammar (`VM_NAME`, `CLUSTER_NAME`, `USER_NAME`, `EMAIL`, `GROUP_NAME`, `HOST_NAME`, `SSH_USER_WORD`, `SSH_KEY_LINE`, `BERTH_CPUS`, `BERTH_MEMORY`, `sshUser_isAdmissible`) are menu's too.

  Breaking: brasa no longer exports `semicolonParser` or its quoting module (use menu's `commandList_parse` and quoting), `word_quote`, `aclTarget_resolve`, `xattrTarget_resolve` or `feedId_parse` (use menu's `feedRef_parse`); a word brasa writes back (echo, `command`, grep's host line, a diagram's argument) is bare by menu's `word_write`, so `%1`, `@x` and `-rf` are now quoted and `a=b` is bare. stratus no longer exports `VM_NAME` or `CLUSTER_NAME`, and its `options_read` stops at `--`. A VM name ending in `-` (`web-`) is refused everywhere; ARGUS counts `waiting` and `registeringFiles` nodes as live, and opens a shared feed's node data under its owner's home. `USER_NAME` refuses a name beginning with `-` or `@` (a name is an operand of `chris user add`, so `--on` would read as an option); stratus and ARGUS say so. An existing CUBE account whose name begins with `@` or `-` can no longer be named by `chris user mod` or `chris passwd`. cumin's `path_extractFeedID` reads `feed_N` only under `feeds/`, in `/proc/jobs/` or bare, as menu's `feedId_parse` does, so a user folder named `feed_7` no longer counts as a feed for listing invalidation or `plugin` continue.

  Upgrade chell and brasa together: a host line's grant string (`command …`, grep's host line) now quotes a word beginning with `-`, `%` or `@` and such a `-e` value, so a chell and a remote brasa on different releases name the same line differently. The mismatch fails closed: the grant is asked again or refused, never widened.

- 9b74e1e: Internal: `PACS_QUERY_OPTIONS` names the options a PACS query line takes.

  A surface reads and writes the line with the kernel's own grammar.

- 51522c9: A first cluster build in READ is refused before it asks or writes anything; the password door is the same on every screen.

  `cluster build` in a READ session now refuses before its first question: nothing is accepted, no lock is kept in the tenancy and no account is asked for (a build already running is still followed). The page's own password control for raising a session, in its own words, now stands on the script screen, the TD controller and the console as it did on the VM controller; a hidden question from the session never takes its form, and a `stratus oci manage` relayed from a shell elsewhere is refused with a note instead of asking here. `chris deploy … --plan` and `play … --status` no longer count as acting, and lines are read by the engine's own word splitting, quotes and all (`STRATUS_READ_FORMS`, `stratusActingVerb_find`). The host-settings-only `vm build` question carries its own purpose (`stratus.vm.build.host`, nothing bills), and `rm -i` asks as a removal (`fs.rm`), so a screen draws it as destroying. `stratusPrompt_get` is now `promptEffect_get`.

  Second review: in READ a `cluster build` on a build already running only watches it (no account asked or kept, no billing recorded, nothing started or resumed). A desktop loaded or a view replayed by a relayed line stays relayed, and a relayed `stratus oci manage` refusal reaches the shell as a failure. With the terminal console and no takeover, the door stands on a sheet over the stage, the console drawer opened. `play … --dry-run` stands in READ like `--status`.

  Third review: the question sheet over the stage has one owner, so a question it displaces is settled as cancelled, never left waiting; and a relayed line's status comes from its run (a refused MANAGE stops a desktop's replay there and fails the load), never from matching its words.

- 4f6862c: SHARE offers the CUBE groups you belong to, read from `id`, and never the group named after you that `id` only projects.

  ARGUS read the groups to offer by running `cat /etc/group` and parsing its text. It now runs `id` and reads its model through `posixIdentityModelSchema`; text alone, or a model that fails the schema, offers no group. `id`'s model gains `memberships`, the CUBE groups alone, beside the printed `groups` list, which still starts with the projected primary group. A real CUBE group that happens to bear your name is offered; with no memberships, SHARE offers EVERYONE and a name to type.

- 4ea7c28: Internal: exports no package in the stack calls are removed; nothing anyone runs changes.

  - calypso: `nonce_isValid` (the daemon's own instance check, `INSTANCE_QUERY` in `instance.ts`, stays), `consoleCage_isActive`, `token_writeFile`.
  - chili: `colorConfig_get`, `files_downloadManyWithProgress`, `rate_format`, `chiliWriter_set`, `chiliWrite` and the writer's `write` member, `json_render`, and the plugin input-format detection (`PluginInputFormat`, `DetectedFormat`, `input_detectFormat`, `pluginNameAndVersion_extractFromImage`, `pluginName_extractFromImage`).
  - cumin: `ChRISPACSRetrieveGroup`, `identityScope_passed`, `feedShares_list`, `chrisVersion_get`, the package's own `main()`, `queryIndex_note`, `pipeline_forget`, `pipelineMemo_count`.
  - fond: `FinalPathCheck`. menu: `ListingItemKind` and `LISTING_ITEM_KINDS`. stratus: `STRATUS_SEGMENT_KEYS`.
  - salsa: `computeResources_list`, `computeResources_listAll`, `job_feedID_get`, `identifyingField_find`, `STOOD_IN_FIELDS`, `criteria_standIn`, `pipelines_listAll`, `dictionary_formatAsCLI`, `plugin_searchPeersByImage`, `storeImport_isSupported`, `feedStatus_refresh`, `files_copy`, `files_copyRecursively` (`path_copy` and the PACS copy's `files_copyTree` remain), and `procTopology_reconcileFeeds` with the scoped reconciliation only it started.
  - brasa: `builtinCommand_descriptionGet`, `pacs_tagValueExtract` (cumin's `tag_extractValue` is the one unwrapper), `path_resolvePure` and `PathContext`, `stackBanner_build` and `stackBanner_compose` (`stackBanner_rows` remains), `shellArguments_pathnameExpanded`.
  - chell: the unused `bootsequence_printIntroPanels`.

- aa0f895: What stratus and ARGUS read is read whole before it is acted on, and nothing unread is said as nothing.

  stratus: a VM's keep is refused unless its deploy record and declaration read by every field adoption uses (a list or a bare object no longer passes), naming the field, and its declaration must read by the rules its `spec.yaml` is read by (the refusal names the field and a fixed reason, never the value); a teardown stops when the VM's keep does not read whole, never taking this host's lock in its place; a kept record is read by the fields its store uses (a VM's lock and ChRIS too) and must name itself (`KeptFolders` and `SpecStore` take the record's schema), and a declaration over one that does not read is refused before its spec is replaced; kept documents keep the fields they were not read for through a read and a merge; a Red Hat cluster list or GoDaddy record list is refused before anything is changed unless every row it cannot use provably names another, names compared in any case, and a Red Hat list with a row that does not read at all makes nothing, its pull secret never asked; a Red Hat refusal is worded by its reason alone, never the rest of the answer; a smoke verdict's null timing reads; a kept verify that does not read is said as kept and unreadable, not as none; and the Kubernetes and Resource Manager JSON answers are parsed by name, refused without quoting.

  menu and ARGUS: an ACL block reads only with its users, groups and public access (`fsAclBlockSchema`), and a feed or a file whose access does not read shows ACCESS UNREAD, never shared with nobody, both read by one reader; a listing carries whether it is fresh, what was unread and what was left out, and a listing of which nothing reads no longer hides the next; a showpiece reads only with its program (`gamesShowSchema`, `GamesShow`), and only what read is shown.

### Patch Changes

- d2e88bb: A file name that arrives from the other side cannot leave its folder. A name delivered to a shell, or listed by ChRIS for a berth's anchor, is placed inside the folder it belongs in or refused by name: never absolute, never climbing out with `..`, never through a link that leads elsewhere. A shell attached to a session elsewhere writes a delivered file only where the `download` line it sent said to; a delivery to any other place, or after the line ended, is refused. A destination written as a variable is not known to the shell that typed it and is refused under a remote session: type the path. A refresh of an anchor whose listing holds a name that cannot be placed keeps the anchor that stands. A delivery says which of the shell's lines is asking, and is honoured against that line alone.
- 8eed0e8: Text written into a quoted attribute cannot end it: both quotes are escaped. `html_escape` now escapes `"` and `'` as well as `&`, `<` and `>`. ARGUS's prompt bar no longer writes markup at all: each segment is an element whose text and title are set as properties, so an identity or a path that reads as markup is shown as what it is. A quoted string in a `/bin` summary is now coloured as a string, which the highlighter always meant to do.
- 139ec23: An answer from CUBE is checked before it is used: a missing or mistyped field fails by name, not later. A field a caller reads without looking must be there and be the kind that is read. Until now the adapter handed an answer back as whatever type its caller named, and a missing id or a string where a number is read went on to fail somewhere else, or not at all. A failure says which field of what was wrong (`CUBE answered a feed whose id is missing, where a number is read`) and never prints the value. A list fails whole on its first bad row and names the row: no listing is returned short by rows it does not mention. Data that is absent is still an empty list; data that is there and is not a list is now an error and no longer an empty list.

  **Incompatible for callers of three exported functions.** `listData_get`, `itemData_get` and `items_get` each take a second argument, the shape, and take no type argument: `listData_get<Feed>(list)` becomes `listData_get(list, shape_build<Feed>('a feed')(['id', 'number'], ['name', 'string']))`, and `shape_object<T>('a thing')` asks only that each row be an object. `shape_build`, `shape_object`, `shape_nullable`, `ShapeError` and the `Shape` type are exported with them. The old one-argument form does not compile.

  In menu, `progressKindSchema` and `progressUnitSchema` are typed as what they yield: the enum or `undefined`. They already parsed an unknown value to `undefined`, while their type claimed the enum.

  Fields that CUBE may answer as null are typed so: the optional text and number fields of `PluginInstanceData`, `PluginData`, `ComputeResourceData`, `InstanceParameterData`, `PipelineRecord` and `PACSQueryRecord` are `string | null` or `number | null` where they were `string` or `number`, and each is held to its kind when it is there. A caller that passed one on as `string | undefined` now has to say what null becomes. `plugin info` no longer shows a null title, description, authors, documentation or category. `shape_build` takes only an object's type. A page whose `data` is there and is not a list, a served item with no data, and a list with a hole in it are each refused where they were read as empty or passed over.

  A plugin instance, listed or read by itself, is held to its id, its feed's id, its plugin's name and its parent's id; a row without them was handed on as a job with no number. A pipeline is held to what one is before it is kept for a later read. Creating a PACS query fails when CUBE gives no receipt with a numeric id, where it answered a query with no id. A feed note with only a title is read as before. `shape_build` and `shape_object` do not take a list's or a function's type.

- fe49411: The games play and draw exactly as before; their longest routines are split into one step per thing they do.

  trek's printf, supernova, nova, attack, abandon, phasers, shields, events, help and the scans; the brasa games' file magic, QR encoder, moon phase, hangman and stopwatch; menu's aquarium, tetris keys, brain logo and DATA graph; and the ARGUS bridge's moves, scans, bursts and controls. Each game's transcripts, the C fixtures, QR matrices and the bridge's markup are pinned and unchanged, and the shape lint (`npm run lint:shape`) holds the games lane at no function over its limits, menu's ANSI parser aside.

- c72bd18: Internal: code that nothing called is gone, and nothing anyone runs behaves differently.

  fond no longer exports `placed_isOwn`, which no package used. The rest was never reachable from outside its own package: cumin's job monitor and activity class, chell's old `chell.ts` barrel, salsa's second PACS result decoder, brasa's wildcard shim and the wildcard expanders only its tests called, stratus's per-command `*_run` wrappers (its tests now declare the command and run it the way the shell does), and options and hooks no caller set. A porter launcher start checks a cohort with one function, and a followed start still refuses a bad one with 400 before its stream begins.

## 0.41.2

### Patch Changes

- 3aa9d0e: A berth login is no longer refused while the berth is alive and still warming up.

  A daemon session listens and writes its berth file once it has connected to CUBE and listed `/bin`; the person's feeds, `/PUBLIC`, `/SHARED`, the groups and the PACS query index warm with it already answering, and Engine Ready is said when the last of them settles. While they run, every prompt context names them (`warmupPending`): chell's prompt says `[warming: public queries]` and ARGUS's status strip `WARMING PUBLIC QUERIES`. The berth launcher waits for the berth file as long as the container runs and its log moves, refusing a berth that stopped (with its last lines), one whose log wrote nothing for 90 s, or one still starting after 240 s; a login while a berth runs with no berth file yet joins that wait instead of being refused with `no berth file yet`.

  porter's login page shows a berth's own boot rows as it boots: the launcher follows the berth's log once, for its wait and for the page, and relays each line to porter (a start asked with `?follow=lines` is answered as NDJSON, the lines then the answer); the attach token is taken out by the launcher and again by porter, which settles an open `[PENDING]` row in place as it does for a session beside it. A launcher from before answers plainly and is read as before.

- a1a900b: A full-screen program run with `!` from a remote chell in a terminal now draws, takes keys and quits back to the prompt. A remote chell whose input and output are a terminal declares its type and size on attach (`tty`); the daemon runs that surface's `!` on a pseudo-terminal of its own and relays bytes, keys and window sizes (`hostPtyStart`, `hostPtyData`, `hostPtyExit`, `hostPtyInput`, `hostPtyResize`), and the line ends with the program's exit status. A surface with no terminal keeps pipes, and Neovim there, which would wait forever for a user interface, is refused by name instead of holding the session (#1498).

## 0.41.1

### Patch Changes

- 8542e36: A `chell --remote … -c` line now exits with the status it ended with on the daemon, not only 1 for an error answer.

  The daemon's `result` message carries the line's `exitCode` (the status `$?` holds there), so a command that answers ok but ends with a status of its own, such as `berth close` that closed nothing, exits 1 through a door as it does run in place. With `-e` a segment ending with any status other than 0 stops the line. A daemon that sends no status is read as before.

## 0.41.0

### Minor Changes

- 6223aeb: Each berth's CPU and memory limits are set at deploy, with `--berth-cpus` and `--berth-memory`. The berth launcher restarts when they change. The berth capacity rule (the host's memory less the profile's floor, divided by one berth's memory; a berth's CPUs are a cap on shared CPUs, not counted) moves to menu, shared by porter and ARGUS, and `chris status` carries a ChRIS's berths and their limits. A deploy refuses a berth memory the machine cannot hold above the profile's floor and `--berth-cpus` above its vCPUs, and restarts the launcher by the policy file on the machine rather than the record.
- fe455c9: A ChRIS's status reads each person's berth through porter, with the admin's credentials, beside the accounts. A berth is running with its CPU and memory, or stopped with the home kept; when porter cannot say, the status says why (an older porter names its version). A porter that starts no berths has answered, and the status says berths are off rather than not read. The live read carries `berths`, `berthsWhy` and `berthsOff`, all optional in the menu schema, so an older daemon and a newer ARGUS work together either way.

## 0.40.0

### Minor Changes

- 0f87832: A machine's controls offer only what can be done, and its ChRIS's profiles and users are listings you edit in place. On a machine that stands the disk and data sliders and boxes start at what runs (ONLY GROWS) and the OS is fixed; ADD SERVICE offers only kinds and ports that can be added and says what it still needs (22 is SSH, a port open already, a name or key it cannot take). CHRIS lists every profile stratus knows with what it puts up and what it needs: MINIMAL can be chosen, COMPLETE is shown as not built yet. ITS USERS lists CUBE's accounts with their UID, GID, groups and email (the password never shown); a new user is a new row, groups are chosen from the ones CUBE holds, and every edit collects into one change block whose APPLY runs each in turn, the engine asking each. `chris user add` takes `--groups`, the new `chris user mod` changes an account's email or groups, and `chris status` reads each account's id and groups. A change only the engine refuses is listed with its reason and left out while the act carries the rest; a button that cannot be pressed is not drawn, and the note under one stands only while it can be pressed.

## 0.39.0

### Minor Changes

- 8f565de: A machine's seats are SPEC, SERVICES and CHRIS: ports and public SSH as services, a ChRIS with its accounts in one pane. SERVICES opens and closes ports with one BUILD, and public SSH for an administrative Linux user (`vm new --ssh <port> --ssh-user ops --ssh-key-file <key.pub>`, key-only, with sudo; `--ssh off` keeps the user and key), set up on the machine over the bastion by a new host step that also admits the declared ports in the machine's own firewall. CHRIS draws the line beside what runs, what a replay does, RUN and its accounts; the VM LOG is shut to its newest line until pressed; SPEC's levers take the width while a build runs. Declaring a VM again no longer marks its ChRIS changed, a replay with no recorded versions says what it does, and the tenancy's vault keeps the newer deploy record.

## 0.38.0

### Minor Changes

- de5a6bf: A CUBE fills itself from the plugin index in git, with a plan and one question; descriptors are checked before upload.

  `plugin sync [source]` reads FNNDSC/chris-plugins (or another index: a GitHub repository at a ref, a directory or `.tar.gz` in CUBE, or a host path), compares it with the connected CUBE and shows the plan — add, add beside an older version, skip, and the reports (newer here, a different descriptor, an image under another version, here but not in the index, a descriptor that fails the checks) — then asks once and uploads four at a time; it never deletes or changes a plugin already there, `--plan` stops at the plan, `--ref` pins the index, and a non-administrator sees the plan and the `sudo` line. `plugin validate` checks descriptors without a CUBE: the index's schema, CUBE's upload rules, the file name, case clashes and every image on its registry (`--offline` skips the last and says so). `plugin index` shows or sets the index sync reads. `plugin add` takes `--json <file>`, and a plugin URL in another CUBE is passed to CUBE's upload; every refusal carries CUBE's own reason. `plugin add` now lives in salsa and brasa: chili's `plugins add` hands its words to salsa, and chili's docker helpers are gone.

## 0.37.0

### Minor Changes

- a00da3e: Models for what runs of each ChRIS and for a deploy's plan; the `vm status` row carries the instance's id.
- 6566de4: A VM's or a cluster's lock is kept in the tenancy, so a lock set on one host holds on every host. It carries when it was set, and stops a teardown from another host. `vm protect` and `cluster protect` write it to the vault from a MANAGE session (a READ session sets it on its host only and says so); every listing reads it back, and a teardown reads it again before it acts. `vm status` and the cluster summary carry `lock {at, kept}`; the VM and TD screens say where the lock is kept and when it was set, and in a READ session declaring a VM and setting a lock raise to MANAGE first.
- 3636084: A model for what stands of each network, and when a cluster's compartment was counted.
- f6424bc: A network's range is read from its VCN, and a cluster's steps are drawn against what its compartment holds. `net status` carries `stands {cidr, at}` and `net build` answers with the VCN read back; the network seat draws the VCN's range with when. The TD controller marks each step that makes something in OCI with what the tenancy holds of it, and a step done of which it holds none as the disagreement.
- 2f4f3b3: A refused line, an answered no and a torn-down thing are rendered where they happen, not left to the log. A refusal is said in its seat with why until the seat sends again; a no is said as declined; a cluster teardown refused for its unreadable volumes is kept on its record so the guard says it coming back. A VM whose machine is gone is offered only what is left to undo; PULL, each source's clone head and SPEND's answer stand in their panels with when.
- 38474eb: What stands is read mid-act, and every panel says what it would undo and what it last did. A VM's row carries the act in flight and what runs even mid-build; a cluster's build keeps its born lock in the tenancy. A torn cluster's steps read as gone; the script screen reads its ChRIS and VMs, holds a network's teardown while a VM stands on it, and says what each undoing stops billing. SAVE, PLAN and ADOPT leave their receipts in place, and a running line reads RUNNING.
- 13842b6: A question asked while its screen was away stands again when the screen opens, and a no is a choice, not a failure. The script and VM screens hold their line's question until they reopen, say RUNNING while it waits, and give a refusal the session's own reason. A line answered no stops a play quietly and is said as declined; the TD teardown's question names what goes and what stops billing; + NEW's price redraws as it arrives; the lock's words say what lifting it writes; a resize names its ports.
- 4e2ce55: A question answered on a screen that did not send its line reads its task as running, and stands over its own seat. Commits wait while a step's task runs; a line whose question stands reads ASKING on its seat and rail. A teardown line says what goes and what it stops billing; a network's TEARDOWN says what it removes and why it is refused, beside it. An edit shows each changed line against the copy as read; a seat's output says which line printed it and when; the header names whose cost it shows; ADOPT's next step names the host folder. The fake's applies can be slowed (STRATUS_FAKE_APPLY_TICKS).
- e20fe22: What stands is priced as it runs, read from the tenancy, never as it is declared. `vm cost` bare reads the tenancy first and gives each VM `runs {rate, at}`: the parts that stand, a torn-down machine billing nothing and its kept data its own. The header's STANDS NOW draws that with when it was read, the declaration on its own row when it differs; a machine's screen prices that machine, the dashboard tile bills what runs, and a cluster built here is priced from its record's compartment.
- ecb4a20: The `vm status` row carries `stands` (what the tenancy runs, with when), `declared` and `declaredKept`.
- 2285cce: What a VM runs is read whole from the tenancy: its open ports, its data's backups and its OS, beside its sizes. `vm status` and the row's `stands` carry `open`, `backup` and `os`; a build line and BUILD WOULD compare each with what is declared; SIZE draws RUNS beside the ports, backups and OS, MACHINE's OPEN is what the security group opens, and TEARDOWN's blocks say whether each part stands as the tenancy answered, with when.

### Patch Changes

- 7ad165e: A new ChRIS account and a first ChRIS deploy ask first, and a machine build answered on its screen reads running. ADD says before the press when no ChRIS stands to add to; unsaved script edits are kept when the screen is left; a torn-down cluster's build count reads as history, and a teardown says what it has not counted instead of calling it standing.

## 0.36.0

### Minor Changes

- 352794c: The `vm cost` model carries `pricesRead`, when the session read the cloud's price list.

## 0.35.0

### Minor Changes

- 2c02bd2: A VM's status row says when the tenancy keeps no SSH key for it (`keyless`). A surface then knows it can only read and tear that machine down.

### Patch Changes

- 28a2e89: A VM's row carries its teardown's steps and, for a found one, the ChRIS its instance names.

  Adds `STRATUS_VM_STATE_EVENT`, the row's optional `teardown` and `found.chris`.

- 274ef4c: A VM row says when the session took it over from the tenancy.

  The row gains an optional `takenFrom`, the moment a VM built by another session was taken into this one's records.

## 0.34.3

### Patch Changes

- 3e54496: A VM row can be found in the tenancy: the state `found`, with what the cloud says of it.

  `VM_STATES` gains `found` and the row an optional `found` (the instance's state, id, shape and size, and whether it carries stratus's tag), for a VM the tenancy runs that the session keeps no record of.

## 0.34.2

### Patch Changes

- 4089a9b: A cluster carries its teardown's steps, and reads PARTLY TORN when a teardown stopped part way.

  The summary gains `teardown` (when it started, and each of destroy, dns, image, volumes, stack, compartment and installer where it stands: not done, running, done, skipped or failed) and the condition PARTLY TORN.

## 0.34.1

### Patch Changes

- bf7b94d: A cluster has the condition TEARING DOWN while its teardown runs.

  CLUSTER_CONDITIONS gains TEARING DOWN between SERVING and FAILED: the teardown's task under way, GONE once it ends.

## 0.34.0

### Minor Changes

- fa14453: The wire gains `elevate`, `vm status` gains a model, and a halted cluster reads PLANNED or PARTLY BUILT.

  `elevateMessageSchema` carries a password once; `elevatedMessageSchema` says granted or why not; `attachedMessageSchema.elevation` says a door stands. `vmStatusModelSchema` (`stratus.vm.status`) is a row per VM. `CLUSTER_CONDITIONS` reads PLANNED and PARTLY BUILT where it read STOPPED (docs/stratus.adoc, D14, D16, D17).

## 0.33.1

### Patch Changes

- 7eaf6d6: A line's standing may name the task running it now, beside its state.

  `running` is the task's path (`/proc/steps/vm-store-apply-machine`), carried by `play --status` (docs/stratus.adoc, D17).

## 0.33.0

### Minor Changes

- ecc91e9: The script screen's three models as schemas: where a script's lines stand, what a shape sells, what a VM costs.

  They are what `play --status` (`manifest.status`), `vm limits` (`stratus.vm.limits`) and `vm cost` (`stratus.vm.cost`) answer beneath their text (docs/stratus.adoc, D17).

## 0.32.0

### Minor Changes

- f6790b6: The stratus wire names say cluster, not domain. They are `ClusterSummary`, `ClustersModel`, `ClusterSizeModel`, `ClusterSpecModel`, `ClusterStep`, `CLUSTER_CONDITIONS`, the model kinds `stratus.clusters` and `stratus.cluster.size`, and the event `stratus.cluster.state`.

## 0.31.1

### Patch Changes

- 4568c64: A domain summary's origin may be `found`: in the tenancy by its tag, not adopted (#1286).

## 0.31.0

### Minor Changes

- 0efbb7c: A PULL in ARGUS runs in the background: the console and every other press stay yours while a retrieve goes on. The press sends `pull … &`; the badges follow it as before, each running joblet is a row on the LANE instrument with a STOP that types `kill %N`, the console prints when one starts, ends or waits for an answer, and RESTART names the joblets it would end (#1273).

  A joblet relays its progress, and any model it answers with, to the surface it came from; its task carries its progress. The heartbeat's lane lists the running joblets, calypso answers `GET /joblets` (token-gated), and a porter login that finds a session on older code keeps it, rather than restart it, while joblets run.

- b8bc519: A line ended with `&` runs in the background as a joblet, so a long pull no longer holds the console it was typed in. It is kept at `/proc/joblets/<N>` with its output in its log; its surface hears `[1] … &` when it starts and `[1]+ Done`, `Failed (exit N): …` or `Stopped` when it ends. `joblets` lists them, `fg %1` answers what one waits on and follows it, `kill %1` and `wait %1` stop and follow one. A joblet stands where its line was typed with that line's variables, its own `cd`s and assignments staying inside it, and holds what its line changes in the same lane as every line; one that needs an answer pauses until someone brings it forward (#1273).

  Every session's runner now carries the core's `joblets` source (a runner source may be `ungated`, needing no tier, and words its own end `notice`, sent to the surface in `data.origin`). An ambient `envelope` event may name its `origin`; calypso sends it to that surface while it is attached. A `Surface` may offer `hold(holds)`, which calypso answers from its lane (`hold_take`). `cwdScope_run` takes a start folder, and a `cd` under one stays in it.

### Patch Changes

- 41769da: Each surface keeps its own last answer, so `@3` counts the listing that surface read. A listing read in a browser no longer renumbers the rows a console is about to act on: calypso hands every line its surface as origin, the kernel keeps one answer per origin, and a numbering goes only to the surface whose line listed. A surface that leaves takes its answer with it; one that attaches has listed nothing yet (#1273).

## 0.30.0

### Minor Changes

- fd1711f: A domain whose build stopped part way reads STOPPED, not SIZING · NOTHING BUILT.

  The new condition covers steps done with none running and the domain not up. The line under it reads PLANNED · NOTHING BILLED when the next step is the first that bills, as after NO at the billing question, and NOT FINISHED otherwise.

- 4bc9d87: The dashboard and every other line keep working while a long build is being followed.

  Following a task (`domain build`, `wait`) steps out of the session's turn between the task's lines, as a question already did, so a pane's reads run meanwhile; STOP still reaches the follow. A line whose browser has closed can now be stopped from any surface. A line typed in one browser never opens on another.

- 02c20bf: Every function name now says what it does: the 462 that put a preposition where the verb goes are renamed (#1227).

  The style guide names a function `<subject>[Qualifier]_<verb>[Adverb]`. Names such as `answerRows_of`, `seriesUID_ofPath`, `options_toParams` and `ask_onPane` put a preposition in the verb's place, which names the result without saying whether the function derives, parses, builds or renders it. They are now `answerRows_derive`, `seriesUID_parse`, `options_convertToParams` and `askOnPane_await`. A preposition may still qualify the verb (`x_readFromCache`) or the object (`askOnPane_await`); it may not start the method.

  `npm run lint:rpn` (`scripts/rpn-prepositions.mjs`) refuses a function, `const` function or underscored method whose method is, or starts with, `of`, `to`, `with`, `from`, `for`, `by`, `as`, `in`, `on` or `at`, and CI runs it. The exported names change with no aliases kept: nothing outside this repository imports them.

- 55e2041: A new domain finds its DNS zone in the tenancy: the only one by default, else one chosen on SIZE or named.

  `domain new` and `domain size` read the tenancy's DNS zones; a named `--base-domain` must be one of them, and with several and none named `domain new` refuses, listing them. The size model carries `dnsZones`. In ARGUS, SIZE shows a ZONE choice and COMMIT stays dark until a zone is set.

## 0.29.0

### Minor Changes

- e1d052d: ARGUS shows the kernel's cohort instead of keeping its own copy. Its GATHER, REMOVE, CLEAR, name and CREATE FEED presses send `gather add|remove|clear|name|feed`, and the band and the GATHER pane redraw from the `gather.cohort` model those verbs answer with, including a line typed at any chell on the session. ARGUS no longer writes `~/gather/current.json`.

  The kernel now fills in what the surface used to supply. `gather add` on a PACS path takes the series' description, modality, file count, patient and study from the query answer the path names (from the PACS mount's cache, so at most one CUBE read per query). A gathered folder is imagery when its name or place says it is a series, by the rule ARGUS's viewer uses, which now lives in `@fnndsc/menu` as `seriesFolder_is`. `gather feed [--title T]` makes the cohort's feed: series still at the PACS are pulled first, then one feed is rooted on every member, folders included. `gather name` answers with the cohort, and so does a `pull` that noted landed folders on it.

  `PacsVfsProvider.queryResult_fetch` is public, and `vfsDispatcher.pacs` names the PACS mount. `pacsQueryModel_build` moved to `builtins/net/query.model.ts` and is still exported from `query.ts`.

- 05ec948: A domain now says everything the TD controller draws: where it stands in one word, what it costs, what is refused on it. `domain status` answers each domain with its condition (SIZING, ASKING, BUILDING, UP, SERVING, FAILED, GONE), whether it bills, whether it was built here, adopted or read from a checkout, what is refused on it and why, its spec, each step with its times, the build's running task, the last plan counted with drift apart, and the last verify check by check. `domain build` shows its domain as a `stratus.domain.state` event at its start, on each line it logs, and before each question. `domain size [--family F]` reads what a new domain is sized against: each zone's free cores and memory, the family's shape and price, and the starting spec. `domain verify` keeps its checks beside the plan, and `domain <name>` reads that one domain.
- 46bc80d: Zod moves to 4.6.7: zod 3 carries a high-severity advisory with no 3.x fix, which failed every build's audit. The advisory is GHSA-mrhx-c7xc-m3w5, memory exhaustion while validating oversized constrained collections. The wire schemas read as before: `.catch` fallbacks, `.default` values, `.passthrough()` and the recursive DICOM tag parse were checked against zod 4. `dicomTagSchema` is typed `z.ZodType<DicomTag, unknown>`; schemas exported from `@fnndsc/menu` are zod 4 schemas, so code that names zod 3's types against them (`ZodTypeDef`, `SafeParseReturnType`) has to move too. A boundary reason now renders a symbol in a path instead of throwing. salsa's nested lockfile, which only the audit reads, overrides zod until a `@fnndsc/menu` built on zod 4 is published, and is back in step with salsa's `package.json`.

## 0.28.0

### Minor Changes

- 49ccdfd: The prompt context gains backend-neutral segments a backend fills in order and a surface draws in order.

  Each segment is a key, a label, a value and a tone.

  A ChRIS daemon sends none and its prompt is unchanged; an older surface ignores them. The tones are leader, place, identity, path, work, note and alert; a surface maps each to its own palette, so no colour crosses the wire (docs/stratus.adoc, D9). Beside the brain, `@fnndsc/menu/logo/td` renders the Trusted Domain mark, the blue North Star in the driver's ring, for the stratus composition's splash.

- 49501d4: A surface can now say whether the session may start jobs that bill, with the optional tasks capability.
- 14f8fc1: A domain's summary can now carry what it costs an hour and so far, at list price, in the optional cost field.
- dcdc6cd: A stratus dashboard shows DOMAINS (each domain's last build step) and CAPACITY (what each zone has free).

  DOMAINS reads `domain status` and CAPACITY reads the new `capacity` command, through the wire's new `stratus.domains` and `stratus.capacity` models (menu). `capacity [<family>…]` lists, for the shape families named or those the domains' specs name, each limit their shapes draw on per zone, permitted and free; a shape now names its limit service. A domain with a step gone wrong shows in red.

## 0.27.0

### Minor Changes

- 21649d1: A running command can show its surface a typed event, and trek shows its state at every Command: prompt.

  `OutputSink` gains `event_write(kind, data)`, the wire gains the `event` message (daemon to the command's origin surface, live only), and the ARGUS client hands events to its host. bsd-trek's `TrekTerminal` gains `state_show`, called with a deep copy of the whole game state before each command is asked for; the session's `trek` sends it as `games.trek.state`. The recorded C games replay unchanged; a terminal that only prints leaves `state_show` out. This is what a bridge that draws the game reads, instead of the printed scans.

## 0.26.0

### Minor Changes

- fb6813d: Any running command can now be stopped, with Ctrl-C or the console's new STOP capsule. A host process it started is killed, and a command that does not end when asked is abandoned after three seconds so the session is free again. A chell that disconnects stops its command, and Ctrl-C reaches a host program in the terminal.

## 0.25.0

### Minor Changes

- 66f1956: sl, cmatrix, rain, asciiquarium, tetris and snake play in the terminal they are typed in; --pane draws them in ARGUS's GAMES pane. The programs move to `@fnndsc/menu/games` so chell and ARGUS run the same ones; chell takes the screen (alternate screen, raw keys, the console's hues) and gives it back on q, Esc or Ctrl-C, and marks the console `playing` meanwhile. The transcript console, with no screen to play on, keeps the pane.

## 0.24.0

### Minor Changes

- 90b7688: The ARGUS console is now a terminal by default wherever the daemon offers one; TRANSCRIPT on its drawer goes back. A browser's terminal can no longer run anything on the daemon's host. Its chell used to declare that it could, so `!cmd`, host pipe segments, `edit` and `download` would have run on the daemon host. These requests now go to the browser that owns the terminal, which refuses `!` and host pipes by name, opens its own editor pane and saves downloads in the browser. Questions stay in the terminal. A terminal's chell marks for the page whether it is at its prompt, running a command or asking, and the page shows it as `data-terminal-state`. Ctrl-C at an open question now abandons it, so the command that asked is told and ends. Commands typed in the page's own terminal move the page as its console's commands always did: a game opens the GAMES pane, `say` speaks and a `cd` re-lists the files pane. An answered pane question is recorded in the terminal's scrollback. A line the terminal wrapped reads back as one line. The smoke suite drives either console (`SMOKE_CONSOLE=terminal|transcript`), and the nightly gains a transcript lane (#1125).
- 554fd24: The ARGUS console can be a terminal: press TERMINAL on the console's drawer, or type `console terminal`. xterm.js then draws the chell the daemon runs for this page, so the browser console is the same shell as a terminal's, with its own prompt, line editing, history, completion and questions in line with their output. It uses the console's font and colours, and a reload reattaches the same terminal. Touch devices get a key row (ESC, TAB, CTRL, arrows). The choice is remembered per device. A daemon that could not build node-pty offers no capsule, and the console stays the transcript. What ARGUS itself runs, such as a pressed DELETE's `rm -i` with its output and result, is mirrored into the terminal, and the daemon no longer echoes that command to the page's own consoles, so nothing prints twice. A pressed verb's question still stands on its pane, console open or closed, and a question with no pane is shown on a sheet over the stage. The transcript stays the default until the smoke drives the terminal (#1125).
- 6bde343: ARGUS's own words now work from any chell on the session, including `desktop show`, `view runs` and `dag census on`. A browser declares the subjects its language claims (whole subjects such as `dag`, `desktop` and `pane`, and only listed verbs of shared ones such as `file open` and `help keys`). The daemon then routes a single command in a claimed subject to that browser instead of the engine, and the chell prints the browser's answer. The browser that owns a chell's terminal answers first, then the most recently active one. With no browser attached, a subject claimed whole is refused by name, and a shared subject stays the session's. Tab completion offers the claimed words. A browser can also send a note to its own consoles, printed above the line being typed. A terminal's chell now tells the daemon which terminal it draws. This is the groundwork for ARGUS's console becoming a terminal (#1125).

## 0.23.0

### Minor Changes

- c73c81b: The daemon offers terminals: a browser's console can be a real chell, run under a pseudo-terminal. A surface sends `terminalOpen` with its size and receives the terminal's bytes as `terminalData`; it sends keystrokes back as `terminalInput`, and size changes as `terminalResize`. Each terminal is the same `chell --remote` a shell would run, attached back to this daemon over loopback. A terminal outlives the socket that opened it: opening it again by its id replays up to about 1 MB of recent output and carries on, even mid-command or mid-question. A terminal nobody is attached to closes after 15 minutes, and `exit` closes it at once. The pseudo-terminal comes from `node-pty` 1.1.0, an optional dependency compiled at install. A daemon where it did not build says `terminals: false` on attach and refuses `terminalOpen` with the reason. ARGUS's console moves onto this in the next release (#1125).
- 1a2a0d0: An open question shows across the session: `? N WAITING` on the ARGUS status strip, and `? N waiting` in chell's prompt. The daemon counts the questions open on every surface: they ride the heartbeat's lane (which surface asked what, and for how long) and every prompt context. ARGUS names each one in the strip's title and adds an ASKING row to the lane instrument; `who` says what each surface is waiting on. A question no longer freezes the session, so this is how a game paused in another tab, or a confirm left in a terminal, is not forgotten (#1128).

## 0.22.2

### Patch Changes

- 9065319: A feed shared with you is marked NEW until you open it, across logins (#1065). RUNS leads with a NEW SINCE YOUR LAST VISIT block, each row marked with who shared it, and the bar counts them. Opening a feed takes its mark off, and CLEAR NEW takes them all. `proc feeds --new` lists them and `proc seen` clears them. Your own feeds and public feeds are never marked.

## 0.22.1

### Patch Changes

- a0f0160: Jump to a feed or a node by its number (#1061). `proc jump 639204` goes to the node, `proc jump feed_4389` to the feed, asking CUBE for anything shared since the roster was walked. A bare number that is both a feed and a node is never guessed: chell names both, and RUNS asks which. RUNS gains JUMP TO on the roster frame: it asks for the number, enters the feed, and selects the node once the graph is drawn, without moving the console's working directory.

## 0.22.0

### Minor Changes

- 183aa7d: Nothing changes on screen: the daemon's attach answer names the session's backend, and ARGUS reads it (#985). menu's `attached` message gains an optional `backend`; calypso fills it from the backend it hosts (`chris`, `null`). ARGUS's `attachBackend_get` reads it, and an older daemon without the field is ChRIS, so a new ARGUS against an old calypso draws what it always drew.
- 27f3021: Nothing changes at the prompt: the engine reads its generic pieces from their own homes, not from cumin (#1001). menu gains the envelope helpers `envelope_ok`, `envelope_error` and `envelope_isOk`, beside the `CommandEnvelope` they make; cumin keeps its own for its callers. brasa reads `Result` and the error stack from fond and the envelope from menu. The error stack is still the one instance cumin shares. The core command group imports its builtins module by module rather than through the builtins barrel. `lint:core-deps` drops from 14 to 9.
- 6752575: Nothing changes at the prompt: a backend brings its long-running steps as tasks, shown under `/proc/<source>` (#983). menu's `Task` has an id, a label, a state (`queued`, `running`, `done`, `failed`, `cancelled`), progress, start and end times and a log tail. A backend's `tasks` lists its sources; one that brings no mount of its own is shown by the core as a folder per task and a file per field (label, state, progress, started, ended, log), its whole log where the source keeps one. The null backend takes task sources too, and CI's core boot lists and reads a fake one. ChRIS's `/proc/jobs` is unchanged; it becomes a source in the next step.

## 0.21.0

### Minor Changes

- 8d15909: Nothing changes for chell, ARGUS or porter users: the engine's output and surface contract now lives in menu. `OutputSink`, `Surface` and their companions are served as `@fnndsc/menu/surface`; brasa re-exports them, and the engine installs its own sink and surface. `BrasaEngine` gains required `sink_install` and `surface_install`, so code that implements it must add both.

## 0.20.0

### Minor Changes

- 5bb17f6: Nothing changes for chell, ARGUS or porter users: a listing entry's shape now belongs to menu, with an open type. `ListingItem` and `listingItemSchema` are menu's, so a backend can list its own kinds beside `dir`, `file`, `link` and `vfs`; fond's `VFSItem.type` opens the same way, and chili re-exports the type.

## 0.19.0

### Minor Changes

- 5a0eef5: The session.notes model: what the installed releases changed, release by release, for a surface to list.

## 0.18.0

### Minor Changes

- 73c0087: A PACS series that arrives is no longer shown as ERROR. The retrieve watch always asks CUBE before it gives up on a series (with no retries, the default, it never did), a series not seen to finish and not yet in CUBE is UNCONFIRMED with its reason rather than ERROR, and the watch waits a minute (not fifteen seconds) for a PACS slow to begin. Progress messages carry an optional `reason`, shown on the ARGUS badge and in pull's summary. In ARGUS a fresh answer finding a series home in CUBE replaces a pull that ended badly, and a pull waiting on its first file paces again instead of drawing a still empty bar. After twenty seconds of silence a pull checks CUBE and then asks whether to keep waiting (a surface that cannot be asked waits a minute). ARGUS runs the PACS pane's pull and query as the operator's own acts rather than instrument traffic, so they can ask.

## 0.17.0

### Minor Changes

- 51315ec: The calypso daemon knows when it is stale. It fingerprints its own packages' code (version and compiled scripts' content) when it starts, reads the fingerprint again on every attach and once a minute, says `stale` in its attach ack, and pushes a `stale` message when the answer flips. ARGUS says CALYPSO DAEMON OUT OF DATE only when the daemon says so, so an ARGUS-only release no longer alarms every running daemon; an open ARGUS learns of an upgrade within a minute. A daemon too old to report `stale` falls back to the build-stamp comparison.
- 33e4f1d: A session restarts from its own browser and stays logged in. Porter's new `POST /restart` (cookie-gated: only the cookie's own session) tells the old calypso daemon why, ends it, and boots a fresh one with chell's new `--saved-token` login, which uses the token the identity saved and refuses rather than come up offline. The browser follows the boot on the greeter; a refused saved token ends at the door with the reason. On SIGTERM the daemon sends `closing` (restart, end or stop) to every surface before it exits, and a remote chell prints why it went. `porter --end` leaves `end` as the reason.
- fe4b6b4: The calypso daemon is restarted by its own operator, behind a door. A RESTART pill stands beside LOG OUT, and the out-of-date notice's cure "Restart the calypso daemon" is a control. Both ask first in the notice's spot ("Restart the calypso daemon? You'll stay logged in; …"), naming what a restart would cut off right now: the running command, unsaved edits, other attached browsers and chells. YES asks the door to restart and follows the greeter back in; another ARGUS on the session says why it dropped and follows on its own. The daemon's heartbeat now lists the attached surfaces (id and kind) and its attach ack gives each surface its own id.

## 0.16.0

### Minor Changes

- 685ed59: ARGUS and the calypso daemon say when they are different builds. ARGUS's build writes its stamp into the bundle; the calypso daemon reads it once at start and reports it in its attach ack (`stack.surface`, optional in the wire schema). When ARGUS's own stamp differs, it says which is older and what to restart — on the status strip, in a dismissible notice, and on the console: "ARGUS is newer than the calypso daemon, so some controls won't work. Restart the calypso daemon." or "ARGUS is older than the calypso daemon. Refresh to load the new ARGUS." A remote chell prints one line at attach when its build differs from the daemon's.

## 0.15.0

### Minor Changes

- 2826f2b: A text file offers EDIT (#831, slice 3b). A file row whose extension is not on the binary list offers EDIT in ARGUS, a feed's note seen through `/proc` included; it runs `edit '<path>'` as a visible line and the kernel opens the editor pane, asking first for a file of a megabyte or more. The binary list moved into the contract package (`EDIT_BINARY_EXTENSIONS`, `path_isEditable`, `EDIT_CONFIRM_BYTES` in @fnndsc/menu), read by the kernel's `edit` for its refusal and by the surface for its offer, so the two cannot disagree. `feed note edit` help now says it edits in the surface's editor. New `docs/cube-feed-coverage.adoc`: each part of a CUBE feed, the kernel verb or path that reaches it, and the known gaps (rename, group permissions, revoking a grant, making a feed private again).
- c1cf57e: An edit crosses the wire to a browser (#831, slice 2). The daemon's `edit` request now names the file being edited (`path`), and a surface may answer `opened`: it took the file into an editor that stays open, so the command saves nothing and says `(opened in the editor)`; each save made in that editor will run as its own command line. The argus client hands an edit to a host editor hook and answers at once that it opened, or refuses in words when it has none (the hook is installed by the editor pane, slice 3). `feed note edit N` is now `edit /proc/jobs/feed_N/note`: a terminal's editor and a browser's pane open the same text and save it the same way, and the title is set with `feed note N --title`.
- 51da853: ARGUS shows and changes a feed's tags (#831, slice 4b). The kernel's roster model (`feed.list`) carries each feed's tags from the cached tags index (one read per tag, never per feed). The runs roster marks a feed with its tags after its title, in one theme hue; a press on a mark filters the roster by it (`tag:`, a new filter-only term in the listing façade), and its × on the indicated row takes it off. A feed row offers NOTE (the editor on `/proc/jobs/feed_N/note`) and TAG. TAG asks a new `choose` question: your tags as pills (the worn ones dimmed), a field for a new name, DONE to end; each pick runs `setfattr`, a new name `mkdir /proc/tags/<name>` first, all as visible lines, and the question comes back with the tag held. A graph on stage reads its feed's note and tags when entered and shows ADD NOTE or EDIT NOTE, TAG and the marks under BACK, re-read after an editor save. A note is never read for the roster (CUBE's feed list says nothing about notes: ChRIS_ultron_backEnd#737).

## 0.14.0

### Minor Changes

- 4864a34: `netstat`: the wire is a readout. The kernel keeps a ledger of every request it makes to CUBE (Node's diagnostics channels, nothing patched) — count since the session or the last reset, by endpoint family with time spent, the last few timed — and `netstat [-n <count>] [-r]` reads it as text and as the `net.stats` model.

## 0.13.0

### Minor Changes

- fbd3f0a: The session lays the universe out itself: once the index is whole the daemon runs orrery's engines for every layout in a worker thread and keeps the places (`proc layout <name>` reports `laying` progress meanwhile). orrery is published; `layoutInput_build` builds the engines' input one way for browser and session, and the universe graph builders live in `@fnndsc/menu`. ARGUS waits on the session's progress instead of settling the same space, keeps places only for the view on stage (SHAPES apart), redraws a view already seen where it stood, and gives the session only default-physics places.
- fbd3f0a: Data facts reader v2: a series in CUBE's PACS store is described by CUBE's own series record (asked once per patient) before any header is read, and each feed records `sourceFeed` when its data lies in another feed's output. Under DATA that lineage is drawn as a faint thread from the source feed's root (`joinFaint`: a thread, never a tube).

## 0.12.0

### Minor Changes

- d1da8ac: `proc universe` carries what each feed's data is (`data`: format, and for DICOM modality and series description) once the index has read it. The reader follows a copy job's links (to files and to folders), reads newest feeds first, four at a time, gives a feed that never answers 45 s before moving on, records a DICOM-named file whose header will not read as DICOM with the reason, and stamps each record with its reader's version so a better reader reads feeds again.
- 0f9ae74: The universe laid out once per identity: `proc layout <name>` answers where a surface last laid the universe out under a layout, and `proc layout put <name> <places>` keeps it beside the index checkpoint. ARGUS puts each settled layout and, in a browser that keeps none, draws from the session's copy at once, settling only feeds new since.
- d8e160c: `proc universe` says when each feed was made (`createdAt`, ISO 8601), the order a replay reveals the space in; a model from an older daemon reads it as empty.

## 0.11.0

### Minor Changes

- dac2d96: menu: the `session.motd` model — who arrived, feeds by scope, jobs by state, the failure rate, how far the index has come, and a fortune.

### Patch Changes

- 50f8a4e: menu: `errored` on a job group in the prompt's landings and in `proc.universe` (zero from an older daemon).
- c82f514: menu: `title` on a landed feed in the prompt context and on a `proc.universe` feed (empty from an older daemon).

## 0.10.0

### Minor Changes

- 8a8dc25: A patient answers to a number: `@PAT001`.

  A PACS answer asked of two patients showed `1` beside each — the patient level had no kind, so it counted itself dim per group. Patients are now a kind of their own: `PAT001`, `PAT002` in their own sequence, lit on the pane, and `pull @PAT001` or `gather add @PAT001` hands a verb every series of every study of theirs, as the row's own GATHER does. A patient has no path of its own, so its address is minted from what names it (`patientAddress_of`, in the wire package, the same string on both sides); a patient the PACS answered nothing for has nothing to hand and wears no number.

- 1bdf876: A row wears the number it answers to.

  A row of the session's last answer can be named by the number beside it — `gather add @2,3,6`, `image @1` — so the number is now DRAWN beside it. The listing façade mints a leading index pill for any level that says how its rows are addressed, and no pane draws a number itself.

  What is numbered is the kernel's ANSWER rather than a rendering of it, so a console table and a graphical pane count the same rows. The lit number is found BY ADDRESS, not by counting down the screen, so a sorted or filtered listing keeps each row's own number instead of renumbering under the operator.

  Every listing leads with the column and every row counts itself; only the rows the kernel reaches wear a LIT number. In a PACS answer that is the series, while the patient and study levels above count themselves dim — the distinction is the hue, never the digits, so a number nothing answers to cannot be mistaken for one that does. Numbers are zero-padded to the widest in their group, so a fourteen-series answer reads 01…14 and the column stays a column. The lit hue is the pane's FRAME hue (`--listing-index-hue`, set per pane), because the pill is chrome and not content: an orange pill beside the browser's orange kind glyph read as one blob and the number stopped being a number.

  The surface learns which listing is numbered from a retained `numbered` message: brasa announces it as the answer changes, calypso relays it and replays it to a surface attaching late, and the addresses travel with it (capped, past which a long listing is numbered in the kernel and unnumbered on screen). The same shape regard already travels in.

  Law: `a-row-wears-the-number-it-answers-to`.

- 5b520c7: An index says what it counts.

  `@2` said nothing about what it counted — in a PACS answer every study read "1", being the only study under its patient — so a bare number is no longer an index. A handle names its KIND and its place in that kind's sequence: `@SER3`, `@STD001`, `@FIL2,3,7`, `@DIR2-4`. One sequence per kind runs across the whole answer, so a handle is a name rather than a position and a sorted listing does not renumber it; zero padding is how the pill draws it, not something to type.

  What a row hands over differs by kind. A series, a file or a folder hands over its path; a STUDY hands over its series — what the surface's GATHER on a study hands over — so `gather add @STD001` and `pull @STD001` act on the whole study from a console exactly as a press does. A verb refuses a kind it does not take, by name and at expansion: `image @STD001` says "image takes a series or a folder or a file; STD001 is a study" instead of resolving to a path and failing three steps later for a reason that names nothing typed.

  On the surface the pill draws the handle, lit in the pane's frame hue on the rows the session reaches, and a study row wears `STD001` where it read a meaningless "1". The `numbered` message carries each row's kind, place and address, so a pane finds its rows by address and draws the code the operator would type.

- 7bba167: The door hands a token: a session can be started by a front that already logged the operator in.

  Today a session is started by the operator, at a terminal, with a password: `chell user@url -p … --daemon`. A login front on a shared host — the porter, the display manager the browser surface needs — exchanges the password for a CUBE token itself and holds the token, never the password. This is the seam that lets it start a session with what it holds.

  - cumin `connection_connectWithToken({ user, url, token })`: proves the token against the server BEFORE writing anything, so a refusal leaves the saved context alone; never exits the process; the refusal travels in the outcome, not on the error stack.
  - brasa `sessionConnect_withToken(user, url, token)`: the headless connect beside `sessionConnect_fromSaved`, setting the context the way a credentialed boot does and leaving the working directory as it was.
  - chell `--auth-token-stdin`: the token comes in on stdin, one line, never on argv where `ps` shows it to the host. Refuses by name: without a `<user>@<url>`, beside `--password`, or with no line on the stream. The boot row reads `Connect  Connected to <url> (token)`.
  - chell `--daemon` off a TTY no longer spawns a console onto its pipe — a boot ends at a login only where there is a terminal to log in on; otherwise the daemon says so and keeps listening, as the standalone `calypso` binary already did.
  - menu `@fnndsc/menu/logo`: the mise brain and its frame renderer move from the kernel to the wire package, decoding with `atob` and touching no Node builtin, so a browser can draw the same brain a terminal boot does. brasa re-exports it; chell and calypso keep their import.

  Exemplar `14_tokenLogin` starts a daemon this way against a live CUBE, off a TTY, in isolated directories, and proves the Connect row and a live berth.

- 1c169d7: The greeter: the door answers at once, and a boot is watched rather than waited for.

  porter: `POST /login` no longer holds the browser for a cold boot. A session already up is entered directly; one that must boot sends the browser to `/greet/<key>`, where the mise brain wakes — the same frames a terminal boot draws, paced by the page — and the daemon's boot rows arrive beneath it as they are written, ANSI and all, from the boot stream. `ready` rests the brain and hands the browser to the session; `failed` says why and offers the door again. The login page wears the same shell with the brain at rest. The porter serves the two modules it draws with from the installed wire package (`/greeter/brain.js`, `/greeter/ansi.js`); a booting identity is pending in the registry and reaches its mount only when its berth answers.

  menu: `@fnndsc/menu/ansi` — the ANSI-to-HTML converter and the console palette, moved from the ARGUS console so a browser greeter renders a boot the way the console renders a transcript; argus keeps the DOM half and re-exports the rest.

- 43b9440: The space of everything run here: the wait is drawn with what is known, and UNIVERSE is a face.

  While the job index warms, RUNS-02 had nothing to show but a refusal and a moving figure. Now the session reports each feed as the index reads it — its jobs collapsed by plugin per place in its pipeline (a fan of three hundred conversions is one node of 300), with a status on every node — on the prompt context (`procWarmup.landed`), and the pane draws them as they arrive: every feed its own small DAG, floating free like molecules in a solution, counts as weight and status as hue, feeds of one pipeline shape pulled together by an unseen anchor so the space settles into constellations. Every node is real. When the index is whole the roster takes over, as before.

  `proc universe` answers the same picture from the cache at any time, whole or warming, and says which; the dashboard's UNIVERSE tile opens it on the RUNS canvas. A feed's status words are now the DAG's own (`finishedWithError`, `started`, …) wherever cumin derives them from counts, so a feed on a surface wears the hue its jobs would.

## 0.9.0

### Minor Changes

- 9cf2ea2: `image <path>`'s text reflection now carries a thumbnail of the middle slice, so a TTY sharing the session shows the picture, not only the facts. The kernel reads the slice's pixels (`dicomSlice_gray` in salsa, uncompressed transfer syntaxes via dcmjs), window/levels to 8-bit with MONOCHROME1 inverted, and box-downsamples to a cell grid; brasa renders it as an ASCII ramp on any pipe or ANSI truecolour half-blocks (`▀`) on a colour terminal. Colour is a new declared surface capability: ARGUS declares it (its DOM console renders ANSI), chell reads its own terminal through chalk, a bare pipe gets the ramp. Compressed pixels say so in one line rather than pulling a codec into the kernel; an unreadable slice leaves the facts and no picture. The ASCII ramp is always the floor.
- d133ef6: `image <path>` is a kernel command, not a surface verb. A new brasa builtin resolves what a path is — a DICOM series folder, a study, a `.dcm`, or a NIfTI/MGZ volume — and emits a typed `image.view` intent (schema and `IMAGE_MODEL_KINDS` in `@fnndsc/menu`) that every surface renders in its own way: ARGUS opens a rendered pane from the intent, a TTY prints the reflection the command renders (for a series, the same facts `dcm series` shows). So the same `image ~/uploads/sag-anon` works from a browser and from a terminal sharing one CALYPSO session. The surface keeps only the subverbs that drive a pane already on the field (`image layout|slice|wl|colormap|save|tags|load|guard|ghost`), declared shared so `image <path>`, `image --help`, and `image` alone fall through to the session; help lives in the kernel's registry. Opening an image no longer drifts into a surface-only verb.
- c70e11e: A landed series says where it was filed, and the image pane answers the press at once. A retrieve is confirmed by count and filed by CUBE a beat later, so the pull's "done" never knew the folder and a surface offering IMAGE on the row waited for the next query. The progress message now carries an optional `path`, `pull` resolves each landed series' folder before its channel closes and says it on the same channel, and the ARGUS PACS row takes the folder from the landing: IMAGE appears the moment the pull says the series is home. In the same breath, `image <path>` puts the pane on stage before the kernel is asked, with `OPENING <name>` on the field and on the bar, so a header read that takes seconds is never seconds of nothing; what could not open is named on the field, and counted loads say their percentage beside the count.

## 0.8.0

### Minor Changes

- 7c793ad: `pacs.query` series carry `folderPath`, the CUBE folder a pulled series landed in, so a surface can open the series as an image from the row that holds it.
- af2df66: New `dicom.series` and `dicom.tags` model kinds: a folder as a series, and a file's tags or a folder's constant-versus-varying split, with identifying tags flagged so a surface can redact by the flag.

## 0.7.0

### Minor Changes

- d89e31b: A feed-list row now carries `jobsErrored` (the errored-or-cancelled count, from the proc cache's per-status counters), so a surface can fill an errored feed's progress bar to the work that actually succeeded — `jobsDone - jobsErrored` over `jobsTotal` — rather than run it full in the error hue. The RUNS roster uses it; a full red bar said nothing a red mark would not.

## 0.6.0

### Minor Changes

- 49634f2: feat(menu): the telemetry heartbeat carries the lane (the running line, since when, how many wait) and CUBE's pace
- 2545ffa: feat(menu): the telemetry heartbeat carries the lab's pulse (`state`)

## 0.5.0

### Minor Changes

- 6cd5ab1: feat(menu): the `feed.indexing` envelope model — a feed asked for while its topology is still being indexed — and a `failed` field on the prompt context's feed-load progress
- 57ba039: feat(menu): the prompt context carries every feed topology walk in flight (`procWarmup.feeds`); `feed` stays the first for older readers
- 98ab832: feat(menu): the prompt context names the roster walk in flight (`procWarmup.roster`: delta or full)

## 0.4.0

### Minor Changes

- 116e8ba: feat(listing): progress is a trait of a row, and a row can carry verbs

  The operator's observation: progress is not a PACS quirk. A feed row should say how far its work has got without anyone opening it, and every level should report — a series its own pull, a study the sum of its series, a patient the sum of its studies.

  **The wire could not say it.** The `feed.list` model carried id, title, owner, status, created and two totals that need resident topology, so a roster genuinely could not know a feed's progress. CUBE's own job counters were already on the process cache, so the kernel now derives `jobsDone` and `jobsTotal` from them — settled meaning finished, errored or cancelled — and they travel with the feed row rather than waiting for topology. Kernel, wire, surface, in that order.

  **Progress aggregates by addition, not by average.** A study's progress is the sum of its series'. An average would let one finished series of a hundred files outweigh a stalled one of ten thousand.

  **A row with nothing scheduled still gets a track**, dimmed. The absence of a bar reads as "no such thing"; a dim track reads as "nothing has happened yet", which is the truth and the more useful statement.

  **Actions are not traits.** A trait says what a row is under some column; an action is a verb applied to it, and it sits outside the column grid because it answers to no cap. Capsules stop click propagation, so pressing one is not also activating the row.

  **Expansion has two modes**, declared rather than assumed: `replace` leaves the parent behind, `fold` keeps it on stage with the child inside. PACS exercises both in the next slice.

  The runs roster gains NODES and PROGRESS, which widened its positional track list from seven columns to nine.

  One smoke assertion changed, and deliberately: it counted seven cells per row as a literal. It now counts cells against the number of caps, which is the invariant that actually protects a positional grid and needs no edit when a column is added.

- 7181f7e: feat: a PACS question can be put to several servers at once

  `--pacsserver a,b` asks each named server and unions the answers into one listing. It is the same fan-out a cohort uses, discriminated by a different column: SERVER rides every study and every patient row, so two answers can be told apart, sorted and filtered.

  **A row names its server only when more than one could have answered.** On a single-server query the column would repeat one value down the page and tell an operator nothing.

  **There is no sweep-everything.** The CUBE this was designed against carries thirteen registered servers, several reading as one-off or per-person registrations; an `--all` would mean thousands of C-FINDs mostly into endpoints of unknown liveness. A fan-out is always something the operator named.

  **A server that could not be reached is `unasked`, not empty.** Verified live: naming a server that does not resolve leaves that row `—` with its reason while the server that did answer still reports what it found. A server that could not be reached has told us nothing about that patient; rendering it as a zero would say the opposite.

  The reason on such a row is stripped of the error stack's debugging prefix where it becomes model data, since it is read in a terminal table and on a graphical surface alike.

  Servers are keyed by their canonical identifier — what CUBE files a query under, and therefore what the replay index matches on, so a question already asked of one server replays while the same question to another is asked fresh.

- d2a4315: feat(menu): a PACS answer can say what it did NOT find

  `pacs.query` described what a query found and nothing else. That makes the answer an operator usually wants — which of these two hundred MRNs have no imaging — the invisible half of the result.

  The model now carries a patient level: every MRN asked, with its status, its study and series counts, the CUBE query that answered for it, and its own provenance.

  **Three states, not two.** `found`, `none` and `unasked`. A query that could not be asked is not a query that found nothing, and rendering a timeout as `0` is precisely the confident stale answer the replay work exists to refuse. An unrecognized status from a newer daemon degrades to `unasked`, the only degrade that never reads as an answer this contract never received.

  The studies keep their shape and stay on the model, each carrying its own `patientId`. The patient level is not a container for them — it is the record of what was _asked_, which is why it cannot be derived: a miss owns no study.

  Provenance is per patient as well as per answer, because a fan-out replays some rows and troubles the PACS for others.

  Optional, as `provenance` is: an envelope from a daemon that predates the fan-out still parses, and a surface reads its absence as the single-question case it could only have been.

- a245b5f: feat: choosing which PACS to ask is a strip you pick from, never a sweep

  SERVER became a column of the study listing, and the law that places a form's fields put its control there with no separate decision to make: the cell stands in SERVER's column, wearing the form's own label.

  It is a **state readout you press** — `PACSDCM`, `PACSDCM +2` — that unfolds a strip of segments beneath the form, one per registered server, lit when included; the field's touch or Esc retracts it, the same retraction grammar the mode frames already use. Not a dropdown: LCARS has no popup layer and should not grow one, since a floating menu is exactly the window chrome this grammar rejects — and a strip of the pane's own width carries thirteen servers where a grid track could not carry three.

  **There is no ALL, and there will not be one.** Thirteen registrations of unknown liveness would mean thousands of C-FINDs mostly into the void. A fan-out is always something the operator named.

  **One chosen is a context; several is a query.** One lowers to a visible `pacs connect`, so the session moves and the linked terminal's prompt follows. Several lowers to `--pacsserver a,b` in the editable line and moves nothing. The prompt changing, or not, is the honest tell.

  **The list comes from the kernel, not from CUBE.** `pacs list` now carries a `pacs.servers` model beside the text it always printed — id, identifier, and which one the session is on. A surface asking CUBE itself would be reading a different CUBE from the one its commands run against. Liveness is deliberately absent: CUBE registers servers, it does not test them, and a field that looked like health would be a claim nobody checked.

  Two things found live: the PACS pane's own commands had no way back to it — the DAG pane's already did — so `pacs list` answered into the void; and the document's retraction listener closed the strip with the very press that opened it.

  Law `a-server-is-named-never-swept`, smoke-enforced.

- 5a339f0: feat: a plugin is data — the manual becomes a projection of the model

  A plugin's substance existed only as text. `cat /bin/<entry>` fetched the plugin, formatted a manual, and that manual was the whole of what any surface could have — a paragraph nothing downstream can act on: not a card, not a parameter list, not a form, not an export.

  The kernel now builds the model first and renders the manual from it. `plugin info pl-dcm2niix-v2.0.0` answers with a `plugin.info` model carrying identity, the authoring facts, and every declared parameter; `cat /bin/pl-dcm2niix-v2.0.0` prints exactly the text it printed before, now as one projection of that model rather than a second independent scrape that can drift from it.

  **Parameters carry the flag as it is typed.** A plugin's own `flag` when it declares one, `--name` otherwise — a form built from the name alone would spell `--inputFile` where the plugin wants `-i`.

  **The parameter list is drained to exhaustion.** `getPluginParameters({ limit: 100 })` was one of the silent truncations catalogued in #401: a plugin declaring more lost the tail and said nothing about it. `pluginParameters_drain` walks to the end, and a live exemplar checks the model's count against the count CUBE itself reports — a client that both fetches and counts can agree with itself while being wrong.

  cumin gains `plugin_find` and `pluginParameters_drain` on the typed contract, so the `/bin` reader no longer reaches past it to the raw client.

  No surface change: this is the wire fact a plugin's one-node graph will read.

- 62761a3: feat(menu): a question says what kind of value it wants

  The wire has always carried a question — `prompt` / `promptAnswer` / `promptError` — and a surface has only ever been able to answer it with a line of text. That is enough for a terminal and not enough for anything else: argus refuses every prompt outright (`the argus surface cannot answer prompts`), so `sudo` dead-ends in the web surface and no control can ask for a value the operator has not already typed.

  A prompt now says what it is asking FOR, so a surface can choose its instrument rather than reading the wording and guessing:

  - **`wants`** — `text`, `secret`, `confirm` or `path`. Open-world: an unrecognized kind degrades to `text`, which every surface can answer, so a question from a newer daemon stays answerable rather than refused.
  - **`path`** — where browsing starts, whether a file or a directory is wanted, and a basename to offer. An errand that opens nowhere in particular is a browser, not an answer.
  - **`commit`** — the word the committing control should read (`EXPORT HERE`). A control reads as what it will do next.

  Everything is optional, so a daemon or a surface that predates this still parses and still answers. `hidden: true` with no kind reads as `secret` — what such a daemon could only have meant — and that reconciliation is `promptKind_of` in `menu` rather than a rule each surface re-derives: two readings of one message is how a terminal and a browser end up masking different things.

  No contract bump: the additions are optional, and `version_isCompatible` refuses on any mismatch, so a bump would turn a backward-compatible change into a hard break.

## 0.3.1

### Patch Changes

- e3948f1: fix(release): publish `@fnndsc/menu`, without which nothing else installs

  `@fnndsc/menu` was marked private, so changesets versioned it and then skipped publishing it. cumin, brasa, chell and calypso all depend on it, so every published version since menu was extracted has been uninstallable from a clean registry:

  ```
  npm install @fnndsc/brasa
  npm error 404  The requested resource '@fnndsc/menu@*' could not be found
  ```

  It worked in development only because the workspace resolves menu locally, and it went unnoticed because nothing ever installed these packages from npm alone.

  menu is an ordinary library — the wire schemas and types three published packages import. Its manifest was already publish-ready and identical in shape to its siblings; only the flag stood in the way. It is dropped.

  The dependency range is pinned to `^0.3.0` at the same time. `"*"` was an artefact of menu being private, since changesets does not rewrite ranges for packages it will not publish, and `"*"` on a published dependency means any future breaking change applies silently.

  `argus` stays private, and correctly so: it is a browser bundle served from calypso's web root, not a library anyone imports.

## 0.3.0

### Minor Changes

- 5dc064e: feat(boot): warm-up leaves the gate, and a failure that leaves it is still heard

  Boot blocked on four prefetches in front of the prompt. Measured against a live CUBE, `/PUBLIC` costs 8.4 seconds and `/SHARED` 9.3 — roughly eighteen seconds an operator spent watching a prompt that was already theirs, buying freshness the stale-serve path delivers a moment later anyway, since the checkpoint restore has already put those listings in the cache.

  Boot now blocks only on `/bin`, which completion cannot work without: an empty completer reads as a broken prompt rather than a fast one. Groups, Feeds, Public and a newly added `/SHARED` step warm behind the prompt under a new `PENDING` boot status. They keep their bounded retry policy; a transient failure should be retried before it is announced.

  `/SHARED` had no step at all before. That is where another identity's work becomes visible, and with nothing to fail, a CUBE that stopped serving shared paths stayed silent until somebody went looking.

  **A deferred step leaves the boot failure gate**, so its failure can no longer stop a daemon binding — and a boot readout has scrolled away by the time it arrives. The failure is held until a later attempt succeeds and carried on the prompt context, so every surface says it: chell's prompt reads `[warm-up failed: groups]`, and argus names it on the JOBS readout in mars with the reason on hover. Named rather than counted, because "Groups" tells an operator which capability is degraded where "1 warm-up failed" only tells them to go looking.

  Nothing reports a deferred completion. A warm that finishes and changes nothing is not news.

  Carries AEGIS law `deferred-warmup-failure-persists` with its smoke, which drives the surface's real prompt-context path rather than asserting a stub.

- 73aa61a: The feed roster (`proc feeds`, the RUNS pane) reports each resident feed's total output size and wall span, derived from the cache with no wire; `cd` into a CFS link now follows it to its target, and a refusal names that target.
- 4f034b9: Host control: `chell --daemon --host-control[=shell,files,pipes]` lets the daemon declare capabilities of its own — `!` runs on the daemon host, pipe segments run there, `upload`/`download` reach its disk — off by default, refused on a non-loopback bind without `--expose-host-control`, and annunciated everywhere (attach ack `hostControl`, the daemon face, the prompt's HOST segment, a remote shell's banner). Without the `files` tier, `upload` under a daemon now refuses instead of reading the daemon host's disk.
- aa25502: The process cache records the compute resource each plugin instance ran on (from the CUBE list row), and the `feed.dag` model carries it per node (`mixed` for a group whose members ran on different resources), so a surface can hue a graph by where its work ran.
- f8d1b1c: Index movement is annunciated: a feed's first-visit topology load (`feed 812 indexing: 3400/20000 17%`) and roster arrivals (`+feed 812`, feeds created since or newly shared) reach the prompt context's `procWarmup` segment — `feed`, `arrived`, and `sweeping` so a renderer can tell a sweep from a load — and the chell prompt renders both. The process cache keeps the two registers (`feedLoad_progress/clear/get`, `arrivals_note/recent`); the salsa feed walk and roster syncs feed them.

## 0.2.0

### Minor Changes

- 97af423: Watches: a surface can keep a running feed live. New wire pair `watch` / `unwatch` (subject = `/proc/jobs/feed_N`, owned per surface, released on detach) and a `watched` report (`live` | `settled` | `stale`). While anyone watches a feed the engine samples it on an adaptive cadence (3 s while it changes, backing off to 30 s when quiet), and whenever a visit changes the cache it publishes the refreshed `feed.dag` model to every surface as a session-bus envelope from the `daemon` surface, off the scrollback. A feed that settles reports `settled` and the watch ends; a failed sample reports `stale` and keeps trying. `proc watch <feed>` / `proc unwatch <feed>` are the console forms (`proc watch` lists). The engine gains an ambient event bus for events it originates on its own. Feed visits within one second of each other now share one sync, and `feedVisit_sync` reports whether it succeeded.
