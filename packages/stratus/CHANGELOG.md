# @fnndsc/stratus

## 0.29.0

### Minor Changes

- 48e99b5: See how full the disks of a VM or a cluster are with `df` in a stratus session. A VM shows its system and data disks with what Docker keeps on each; a cluster shows its volume claims and its nodes' own disks. `df -h store` reads one.

  A ChRIS deploy on a VM now ends by removing the images it replaced, berth images included, and the build cache: left behind, they filled a VM's system disk. A new VM keeps Docker's images on its data disk, and Docker there waits for that disk to be mounted.

### Patch Changes

- Updated dependencies [c07dc35]
- Updated dependencies [48e99b5]
- Updated dependencies [94991ae]
- Updated dependencies [ecc69a2]
- Updated dependencies [491e345]
- Updated dependencies [974946f]
  - @fnndsc/brasa@0.61.0
  - @fnndsc/calypso@0.32.0
  - @fnndsc/menu@0.48.0

## 0.28.0

### Minor Changes

- 1434d92: A ChRIS on an OpenShift cluster can be filled with plugins by `chris plugin sync`, as one on a VM can. `play --status` also says where a script's ChRIS lines stand on a cluster.
- b670db3: An account's password can be given before the account is made: `chris user password <name> --on <chris>`. It is typed hidden, kept on this host for its owner alone, used by the line that makes the account, then removed. A VM's first deploy takes the admin's the same way.
- 6522490: People can sign in to a ChRIS on a cluster at an address of your own, with a certificate browsers trust.

  `chris deploy <name> --on <cluster> --porter-host <address>` sets it and the ChRIS keeps it. ARGUS has SIGN-IN ADDRESS on a new Trusted Domain, on CHRIS before its first deploy, and on CHRIS once it is up, with the DNS record to add.

  A deploy on a cluster adds that record itself when the domain is at GoDaddy and this host holds its key (`~/.config/stratus/godaddy`). It asks first, or takes `--yes` in a script.

  A deploy on a cluster says what it is doing: its jobs are listed on CHRIS, with the one that is running and what it waits for, such as Let's Encrypt checking the addresses.

- 1434d92: A build, a deploy or an account line can answer its own question with `--yes`, so a script runs unattended. The question and its cost are still printed; a password is still asked, and no teardown takes it.

### Patch Changes

- Updated dependencies [b670db3]
- Updated dependencies [6522490]
- Updated dependencies [1434d92]
  - @fnndsc/menu@0.47.0
  - @fnndsc/brasa@0.60.0
  - @fnndsc/calypso@0.31.3

## 0.27.2

### Patch Changes

- 5926171: Find more languages and tools in a berth, from R and PyTorch to ping. New: R, PyTorch, LaTeX, DataLad, ffmpeg, network and debugging tools, Claude Code and Codex. The image is larger, so the first deploy that downloads it to a cluster takes longer.
- Updated dependencies [3ba1be7]
  - @fnndsc/menu@0.46.1
  - @fnndsc/calypso@0.31.2

## 0.27.1

### Patch Changes

- e44fdc5: See berths start while a deploy adds them to a cluster. The deploy screen listed the parts of the deploy before it, all UP, until the last minute, and berths were in no list. Parts are now read as a deploy begins, with Berths among them.

## 0.27.0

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

- 9d5c724: A ChRIS deployed on an OpenShift cluster can now write to its shared file store, and gets the right core plugins. stratus gives the store to ChRIS's user before ChRIS starts, and registers pl-dircopy, pl-tsdircopy and pl-topologicalcopy where the chart named three other plugins.
- f541ca6: A Trusted Domain shows what it will cost once built until billing starts, at the same price BUILD asks with.
- 3b24732: A deploy that adds to a running ChRIS says what it is adding, such as the web interface.
- a8e2b39: Workers added after an OpenShift install now join the cluster on Oracle Cloud. Before, stratus did not recognize their full names and never approved their certificates.
- fb77e70: A cluster build adds its workers on OCI: the workers' plan is given its region, and no longer fails without one.
- Updated dependencies [62c4be4]
- Updated dependencies [d07f5bf]
- Updated dependencies [96952eb]
- Updated dependencies [c1f1134]
- Updated dependencies [f541ca6]
- Updated dependencies [e44519d]
- Updated dependencies [2536b03]
- Updated dependencies [7270c14]
  - @fnndsc/menu@0.46.0
  - @fnndsc/brasa@0.59.1
  - @fnndsc/calypso@0.31.1

## 0.26.0

### Minor Changes

- 4848f30: cluster status, vm status and net status read RUNNING and TORN DOWN, as ARGUS does. A cluster's block is headed by its condition, and one found in the tenancy says NOT ADOPTED.

## 0.25.0

### Minor Changes

- ed229d8: chris deploy leaves its pfcon one compute resource, under the name asked. A lone compute under another name is renamed, keeping its plugins and jobs; an empty one beside the name asked is removed.
- 739decf: A network's bastion can admit more hosts than the one that builds it. `net new <name> --cidr <range> --admit <address,...>` names the public addresses it admits; `net status` lists them.

### Patch Changes

- 739decf: A vault secret no longer fills up its thirty versions. Before each write stratus schedules the older versions for deletion and keeps the newest five.

## 0.24.0

### Minor Changes

- c859037: A new Trusted Domain on OpenShift can be given CUBE's public name on SIZE, beside its NAME.

  SIZE's NEW holds CUBE ADDRESS next to NAME, its placeholder the cluster's own `cube.apps.<name>.<zone>`. Left empty, nothing changes; given a host name such as `blt.chrisproject.org`, the tenant line BUILD sends carries it as `--param CUBE_HOST=<host>`, and a name that is not a host holds BUILD. `tenant.mise` takes `CUBE_HOST` (empty unless given, leaving the cluster's own host) and passes it to `chris deploy … --cube-host` when given.

- 8c40745: A ChRIS on a cluster answers at a public name the operator chooses, with a Let's Encrypt certificate browsers trust.

  `chris deploy <name> --on <cluster> --cube-host <fqdn>` puts CUBE at that name instead of `cube.apps.<cluster>.<zone>`, kept with the ChRIS so a redeploy keeps it and a redeploy with another changes it (one label names a host under the cluster's apps domain). A name in the cluster's own OCI zone gets its A record from stratus; a name outside it, such as `blt.chrisproject.org` at GoDaddy, gets none: the deploy says the CNAME the operator adds and reads public DNS for it. `--acme-email <address>` asks for a certificate for that name from Let's Encrypt (`--issuer staging` for a trial, `production` by default): the deploy installs the cert-manager Operator for Red Hat OpenShift through a Subscription, both Let's Encrypt ClusterIssuers solving HTTP-01 through the router, and CUBE's Certificate, waits for public DNS to give the name the cluster's address, and points the chart's Route at the certificate's secret with `spec.tls.externalCertificate`. After the rollout it checks the name resolves to the cluster and serves a certificate the router's CA did not sign. The menu adds `--cube-host`, `--acme-email` and `--issuer` to `chris deploy`'s value options.

- c1fe912: ChRIS runs CUBE 6.12.0 with pfcon 6.0.7, on a VM and on a cluster (fnndsc/chris 1.2.0), with CUBE's cache and queues.

  A VM's `minimal` profile and the chart carry the same pair and the same services. There are five Celery workers, one per class of CUBE's queues: `worker-mains` (`submit,status`), `worker-register`, `worker-heavy` (`register_large,delete`, both with a cold shutdown), `worker-background` (`cleanup,pacs`) and `worker-periodic`. CUBE's shared cache (`CACHE_URL`, which CUBE 6.12 requires) runs on a Dragonfly in cache mode, apart from the broker. pfcon 6 runs each job's copy, upload and delete from `ghcr.io/fnndsc/pfconopjob:6.0.7` (`PFCON_OP_IMAGE`), which a VM deploy pulls. On a VM, both Dragonflies move to v2.0.2 and the broker keeps its queues in a `broker` volume. The `worker` service is now `worker-mains`, and a replay removes the old one. A cluster deploy installs chart 1.2.0 and also waits on `cache`, `worker-register`, `worker-heavy` and `worker-background`.

- 78f1ba5: A CUBE account can be deleted on a VM or a cluster: `chris user rm <name>` lists what goes with it, then asks.

  The account is deleted in CUBE's container with CUBE's own user model (on a cluster, CUBE's server pod), the program on stdin. The same program first reads, read-only, what Django's delete would take with it: feeds (named, the first ten), plugin instances, files with uploads and PACS files, folders, group memberships, tokens and any other row by its model. `--force` skips only the question. The admin `chris`, superusers, staff, members of CUBE's admin group and an account CUBE does not hold are always refused. It needs MANAGE: `chris user rm` joins the acting verbs, and its question carries the purpose `stratus.chris.user.remove`, whose yes destroys.

- e0a6863: A cluster build makes a ReadWriteMany file store on OCI File Storage, and its teardown keeps the file system.

  The new `files` step makes the file system outside the cluster's stack and a mount target in the cluster's network, with NFS open to it. After the install the cluster has an `oci-fss` StorageClass beside the default `oci-bv`. `verify` claims a ReadWriteMany volume on it and deletes the claim again. ChRIS's file-store claim goes on the kept file system; Postgres stays on block volumes. A teardown removes the mount and keeps the file system, recorded as kept on purpose in the tenancy. A rebuild of the same name mounts it again. `cluster teardown <name> --all` deletes it. `cluster status` shows the file store's rate per GB-month.

- baf959b: An OpenShift cluster stratus builds installs in FIPS mode by default; `cluster new --fips off` turns it off before the build.

  The spec carries `fips: on|off` beside `family:`, and the build's `cluster` step sets the installer's install-config override `{"fips":true}` when it is on. FIPS is set at install: once the installer has made the cluster, `cluster new` refuses another FIPS and says a change means a rebuild. A kept spec without the line, and a cluster found in the tenancy, read as FIPS off. The cluster spec model in menu carries `fips`. On the TD controller's SIZE, a pill at the end of the TIER row reads `FIPS: ON` (green) and a press turns it `FIPS: OFF` (orange) and back, BUILD's line then carrying `--fips off`; a standing cluster shows its FIPS read-only on SIZE and OVERVIEW.

- 11906f2: A cluster's control plane can be one node (single-node OpenShift) as well as three, and never two.

  `cluster new --plane 1x8/24` declares a single node in the first availability domain, registered with the Assisted Installer as `control_plane_count: 1`; any count but 1 or 3 is refused with the etcd quorum reason. A single node installs alone: the installer refuses workers beside it, so `--plane 1x…` with workers is refused until workers can join after the install. Cost counts the three load balancers Oracle's stack makes for one node as for three.

- 50d3d26: CUBE's sign-up is off on a cluster as on a VM; a tenant replay keeps the chosen host; teardown removes the CUBE record.

  `values-openshift.yaml` sets `DISABLE_USER_ACCOUNT_CREATION: "true"`, so CUBE's public registration endpoint makes no account on a cluster either. The seed phase makes the smoke journey's test user inside CUBE's server pod with `kubectl exec`, CUBE's own user model, its program and password on stdin and never on the command line, as a VM's deploy makes accounts in CUBE's container; chrisomatic registers only the compute resource and the plugins. `kubectl` joins `helm` and `uv` on the host. `tenant.mise` takes `CUBE_HOST`, `ACME_EMAIL` and `ISSUER`, each empty unless given, and passes each to `chris deploy … --on <cluster>` only when it is given, so a replay no longer passes `--cube-host cube` and moves a chosen host back. The cluster's record keeps each DNS record a ChRIS deploy pointed CUBE's host with (`cubeRecords`); `cluster teardown` removes an A record stratus wrote in the cluster's zone in its `dns` step, beside the cluster's own three, and names in its answer a record the operator added at another DNS host, which stratus never wrote and leaves. The OpenShift values and the placement code now say that `pfcon.pman` is fnndsc/chris 1.0.8's key for the pman container that chart still runs beside pfcon 5.2.3.

- c14a673: A single control-plane node takes at most two workers, Red Hat's tested maximum; cluster new and cluster grow refuse a third.

  For more, build a STANDARD cluster (three control-plane nodes); its file store carries ChRIS's files over.

- 56ab9f8: Every cluster's workers now join once its control plane is installed, and `cluster grow` adds workers to a cluster.

  The control plane installs alone, one node or three, with the cluster's stack at compute count 0. The build's new `workers` step then adds the spec's workers as day-2 workers, so `cluster new solo --plane 1x8/24 --workers 1x4/40` (COMPACT), `--workers 2x4/40` (BASIC) and `--plane 3x8/24 --workers 3x4/40` (STANDARD) are built by one mechanism. The step imports the installed cluster at the Assisted Installer as a day-2 cluster with its own discovery image, makes the machines with Oracle's pinned `add-nodes` stack (wired into the apps load balancer's ingress backends), installs each host, approves each new node's two certificate signing requests by name, and is done when every node is Ready; `workers.json` keeps its progress so a rerun repeats nothing. `cluster grow <name> --workers N` raises the spec's worker count, asks with the cost of the workers it adds, and runs that same step and `verify` again; it never removes a worker. A cluster installed earlier with its workers keeps them, and grow adds beyond them. `cluster plan` prices the day-2 workers, `verify` counts them, the OCI preflight no longer refuses workers, and a teardown removes their stacks, images and day-2 records first. The menu adds `cluster grow` to the acting verbs and the `stratus.cluster.workers.bill` question.

- 8155671: A stratus session has a home of its own, `/home/<user>`, holding the person's scripts and the host's records.

  `cd` alone and `~` land in `/home/<user>` on the daemon's host, and a new session starts there, connected or not. `~/scripts/` is the script library's own folder, the same one `/scripts/mine` shows. `~/vms/`, `~/clusters/` and `~/chris/` hold one read-only file per record this host keeps, whose text is what `vm status`, `cluster status` and `chris status` show of it from the record; secrets never appear, and a write there is refused. `tenant.mise` moves from the tenancy's `clusters/` to the home, so `play ~/tenant.mise` still finds it. The prompt context carries `home`, the session's home directory, from both the stratus and the ChRIS backend.

- 1cbf984: A stratus session declares hosts it did not build and finds the CUBEs running on them, read-only.

  `host new <name> --ssh <user>@<address> [--key <file>]` declares a lab server or workstation reached over ssh, and `host new <name> --local` the machine the session runs on; `host forget <name>` drops the record and never touches the host. `host status` reads each host: whether it answers, its container engine (Docker or Podman) and version, and every CUBE running there with its version, its address and whether it answers HTTP, with no credential sent. A CUBE found this way was not deployed by stratus: no secret is held for it and no verb changes it. `chris status` lists it marked found, `~/hosts/<name>` holds each host's record, and `@fnndsc/menu` carries the `stratus.hosts` model and a `found` list on `stratus.chris.status`. The fake cloud's hosts answer as a lab box running miniChRIS.

- 71a8863: A refused OpenShift install fails `cluster build` at once with Red Hat's reason, and FIPS is off and refused (#1681).

  Once the install has started, a cluster that Red Hat's installer puts back to ready or insufficient fails the `run` step at the next read. The reason is Red Hat's own, from the cluster's event log, cut to the line that decides it, and the next `cluster build` starts the install again. A new cluster is FIPS off, and `cluster new --fips on` is refused: Red Hat's hosted Assisted Installer cannot install a FIPS cluster. With FIPS on, the build's preflight refuses an SSH key that is not RSA or ECDSA, and names the types that work.

- 5349c0e: The discovery image copy now says how far it has come (`210 of 1,100 MB · 270 KB/s`), so a build never looks stalled.

  The `iso` step reports as its bytes move: the step's detail at most every five seconds, and a log line on each twentieth of the image and at least once a minute. ARGUS draws the line on the iso tile and the count on the running BUILD pill (`BUILD · RUNNING · ISO · 210 OF 1,100 MB`), and neither reads LAST HEARD while reports arrive. A cluster's step carries the count as `progress`, and menu's activity contract says it in words (`progress_text`).

- 4c88366: The tenancy now keeps a cluster's spec and a short history, so a torn-down cluster can be built again from any host. The keep (`mise-cluster-<name>`) holds the spec, its DNS zone, CUBE's hosts, the kept file system and the newest 20 history lines (each build's start and end, each teardown), never the kubeconfig or passwords. On a host with no record of the cluster, `cluster new <name>` starts a torn-down cluster over from what the tenancy keeps, and refuses one that is still standing. `cluster status` says whether the spec is kept in the tenancy and how many history lines are kept, or that the tenancy did not answer.
- c8c08c2: A cluster that was torn down can be built again under the same name. `cluster new <name>` on a torn-down cluster writes a new record and spec, with FIPS off. The build mounts the file system the teardown kept. The last state is saved beside the new one as `torn-down-<when>.json`. In ARGUS, a torn-down cluster now shows a BUILD AGAIN button. It opens the SIZE screen with everything as it was: the sizes, FIPS and the CUBE address. You can change anything there, then press BUILD.
- ad19ee4: A running build step says what it waits on: hosts the hosts registered and ready, run the install's percent and note.

  `cluster status` and the build's state event carry it as `waiting` on the step while it runs; the step's log gets the line when it changes.

- 1961e73: A teardown step now records what its Resource Manager job is doing: the job's state and its last log line.

  `job_run` says it on every poll, for every Resource Manager job (build, teardown, mount, workers); the teardown keeps it on the running step's record and `cluster status` carries it. The teardown's steps are `@fnndsc/menu`'s `CLUSTER_TEARDOWN_STEPS`. The fake cloud's destroy job says it too.

- ee1c89a: SIZE offers tiers to start from, says what each block of levers sizes, and marks Red Hat's minimum and the suggestion.

  The cluster controller's SIZE opens a new cluster on STANDARD (3 control-plane nodes of 8 vCPU and 24 GiB, 3 workers of 4 vCPU and 40 GiB), its values in the levers. Pressing a tier sets the levers; moving any lever turns the tier to CUSTOM. COMPACT and BASIC, one control-plane node with one or two workers, are shown greyed until stratus builds a one-node control plane. Each tier's line gives its shape, its rate from the price list and what it holds. `cluster new` now refuses a control-plane node under 4 vCPU and 16 GiB, or a worker under 2 vCPU and 8 GiB, Red Hat's minimums, the same numbers SIZE marks.

- 6f28702: A tenant's CUBE host, certificate account and issuer are empty unless given; its deploy line carries only those given.

  `tenant.mise` declares `CUBE_HOST`, `ACME_EMAIL` and `ISSUER` with empty defaults and writes each option as `${CUBE_HOST:+--cube-host ${CUBE_HOST}}`, so a play without them sends `chris deploy … --on <cluster>` with the options left out, which keeps what the ChRIS's record holds (the cluster's own host on a first deploy). `chris deploy` no longer reads the word `kept` for `--cube-host`, `--acme-email` or `--issuer`; given there, it is a value like any other.

### Patch Changes

- 9da46ca: A Trusted Domain's actions now sit in one row that is always in view, and its cost is in the body for every state. BUILD AGAIN opens on the torn-down cluster's own spec even before prices are read; an unbuilt spec can be resized on SIZE; FIPS on a rebuild can go back on. MODE and CONDITION are readouts, not pills; the run's view is called PROGRESS; KILL is never dropped while the build is followed. A torn-down cluster's cost names the file system its teardown kept.
- 19e2d77: A cluster deploy fetches the ChRIS chart from harbor-medical-ai.github.io/charts, where the charts now publish.

  The old address, fnndsc.github.io/charts, answers 404 since the repository moved to HARBOR-Medical-AI/charts.

- cba0df7: ChRIS on a cluster installs fnndsc/chris 1.1.0: pfcon 5.3.1 makes plugin Jobs itself, with no pman and no image mirror.

  `chris deploy … --on <cluster>` installs chart 1.1.0, whose pfcon 2.0.0 subchart runs pfcon 5.3.1 in one container that makes each plugin's Job itself under the Role `<release>-pfcon-job-creator`; CUBE stays 6.11.0. On a ReadWriteOnce storebase the plugin jobs are pinned with `pfcon.jobs.nodeSelector.kubernetes\.io/hostname`, which pfcon reads as `NODE_SELECTOR`; the chart refuses any `pfcon.pman` key. The chart pulls postgresql, rabbitmq, nats and the heart pod's init image from `docker.io/bitnamilegacy`, so the deploy no longer makes the cluster-wide `bitnami-legacy` ImageTagMirrorSet or waits for the nodes to take it. A cluster that already has that mirror keeps it; nothing pulls through it.

- 245568e: ChRIS on a cluster with a file store runs its pods and plugin jobs on any node, no longer pinned to one.

  When ChRIS's storebase claim is ReadWriteMany on `oci-fss`, `chris deploy --on <cluster>` turns the chart's pod-affinity workaround off and sets no node selector for pfcon or its plugin jobs. A storebase claim that stays ReadWriteOnce (a cluster without a file store, or a claim kept on `oci-bv`) keeps the workaround and its pinned node as before.

- 73f4b85: Internal: the Red Hat account keeper is held to make each missing folder 700 and its file 600.

  porter's per-person creds tree relies on it.

- 77a21e2: stratus's questions, refusals and step notes speak plain English.

  Asks, refusals, step notes, preflight lines, errors and command help were rewritten in short, active sentences that name the command to run, with every cost and every "nothing was changed" kept.

- ead372f: When the nodes' SSH key is missing, a cluster build's preflight says which file it belongs in and what goes there.

  The SSH key check reads "no public key at <file>: put there the OpenSSH public key (one line, ssh-ed25519 …) the cluster's nodes will trust", naming the `--ssh-key` file (default `~/.ssh/id_ed25519.pub`). A new stack's plan and the installer say the same.

- Updated dependencies [9da46ca]
- Updated dependencies [685b053]
- Updated dependencies [6f28702]
- Updated dependencies [bf863d4]
- Updated dependencies [19ed33f]
- Updated dependencies [311ba50]
- Updated dependencies [8c40745]
- Updated dependencies [78f1ba5]
- Updated dependencies [baf959b]
- Updated dependencies [1961e73]
- Updated dependencies [71a8863]
- Updated dependencies [311ba50]
- Updated dependencies [ad19ee4]
- Updated dependencies [56ab9f8]
- Updated dependencies [8155671]
- Updated dependencies [1cbf984]
- Updated dependencies [5349c0e]
- Updated dependencies [c8c08c2]
- Updated dependencies [ee1c89a]
- Updated dependencies [a7c62e3]
- Updated dependencies [fc991c6]
  - @fnndsc/menu@0.45.0
  - @fnndsc/brasa@0.59.0
  - @fnndsc/calypso@0.31.0

## 0.23.0

### Minor Changes

- 1c4b6a5: ChRIS goes on a built OpenShift cluster with its own name: chris deploy <name> --on <cluster> --profile minimal. The run deploys the chart, seeds it and runs the smoke journey as one task, and a failure resumes at the phase that failed. A first deploy asks; a replay that changes nothing asks nothing. The ChRIS's record and secrets, the chart's admin password among them, are kept under its name on the host and in the tenancy's vault (mise-chris-<name>). cluster build now ends at verify, and a cluster reads SERVING once a ChRIS on it passes its smoke journey. In menu, a cluster's summary lists the ChRIS on it (name, address, condition, phases), a ChRIS plan can name its target, and chris deploy takes --on as a value option.

### Patch Changes

- Updated dependencies [1c4b6a5]
  - @fnndsc/menu@0.44.0
  - @fnndsc/brasa@0.58.3
  - @fnndsc/calypso@0.30.3

## 0.22.0

### Minor Changes

- a962fb5: A torn-down cluster with nothing left but what is kept on purpose reads retired; one with more left reads its leftovers. `cluster keep <name> dns buckets` names what is kept, in the tenancy beside the cluster's lock so every host reads it. A VM whose teardown kept only its data reads retired too.

### Patch Changes

- d2ac85f: A stratus daemon no longer grinds to a halt after hours of use, leaving its home blank. The build, Resource Manager and vault calls are made once per region instead of per command, so their SDK clients' circuit-breaker timers no longer pile up until they hold the daemon's one thread.
- 1aa7a42: A cluster whose record here missed its teardown now reads GONE in `cluster status`, not built. One host can keep more than one stratus record set (a porter door's stratus session and a daemon started by hand), and a teardown writes only the set it ran from, so the other went on reporting every build step done for a cluster the tenancy no longer holds (#1632). When the compartment is counted and nothing of the cluster is live while its record says its machines stand, the summary's condition is GONE with billing off, and a `gone` line says the record missed its teardown. The read writes nothing to the record.
- Updated dependencies [4e0ed6d]
- Updated dependencies [65a708f]
- Updated dependencies [a962fb5]
  - @fnndsc/brasa@0.58.2
  - @fnndsc/menu@0.43.0
  - @fnndsc/calypso@0.30.2

## 0.21.1

### Patch Changes

- 0fb688c: Close Round 4 S1 findings, redirect/pipe status propagation, and daemon/porter liveness guards.

  How: ARGUS honours `?ws=` only when `__ARGUS_DEV__` is active, keeps dormant group snapshots in `sessionStorage` without canvas thumbnails, and clears `sessionStorage` and `argus.*` `localStorage` keys on `LOG OUT`. `stratus` cluster teardown sweeps unattributed `openshift-tags.*` block volumes only when the compartment is the cluster's own (`clusters/<name>`). `chili` resolves only the parent path (`entry: true`) in `files_rm` and `files_mv` so links are removed or moved as links rather than their targets, refuses `<group> delete <searchable>` when `<searchable>` parses to zero `key:value` filters, and applies `.exitOverride()` to nested Commander programs. `brasa` propagates command failure status through `>` / `>>` redirects and `|` pipelines, refuses unresolved references before truncating a redirect target, and checks `surface_get()` in `capability_require`. `cumin`'s `pacsRetrieve_delete` falls back to `apiRoot_read(client)` when `auth.cubeUrl` is absent. `calypso` attaches error listeners to client WebSockets and host pipe `stdin` streams, and `porter` catches detached recovery/settle promises and bounds `docker exec` by a 10 s timeout and 1 MiB output limit.

- Updated dependencies [0fb688c]
  - @fnndsc/brasa@0.58.1
  - @fnndsc/calypso@0.30.1

## 0.21.0

### Minor Changes

- 6401a32: A machine's build, a password set from its row and a PACS export follow what the session says happened.

  None of them reads the words a line prints any more.

  How: four places in ARGUS decided from wording. A VM build now sends a step event as each of its tasks begins and ends (`stratus.vm.step`: the machine, the step, begun, done or failed, and a plan's counts), and the VM controller draws the run from those, taking only the events of the line it sent itself. A question carries the id of the line that raised it and, where its command names them, what it is for and about (`purpose`, `subject`; `repl_confirm` and `repl_questionHidden` take them): the controller answers a password question from its row only when the question is that row's own line's, for that machine and account, named for that purpose and of the kind expected, and offers YES and NO when a question wants a yes or a no. A line is read as declined from the `line.declined` model and as failed from the session's own error. `pacs query --csv-to` names the file it wrote in its answer's model (`written`), and the PACS pane shows WROTE from that. `desktop load` and `desktop save` act on whether the session did what was asked. A daemon or a surface from before this still works: the new fields are optional, and a question that names nothing is the operator's to answer.

- bc7547c: An empty or relative XDG folder variable no longer puts caches and state beside the working folder.

  `@fnndsc/fond` exports `xdgDir_resolve(kind, env, home)`: the XDG variable for `config`, `state`, `cache` or `data` when it is set to an absolute path, else the folder under the home; cumin's caches and config, salsa's pipeline packages, stratus's records and scripts, brasa's runner and query records, chell's settings (on Linux; macOS and Windows keep their own folders), door file and history all use it. It also exports `home_expand` (`~` and `~/…` made the home folder), which stratus uses; porter makes a credential path absolute over it, so a `~name` path is no longer read as the home folder. Porter's state root and its berth layout are calypso's (`@fnndsc/calypso/berth` exports `porterStateRoot_resolve`, `porterSessionRuntime_path` and `berthFolder_pathIn`): an empty `PORTER_STATE_DIR` is unset and a trailing `/` is dropped, the same in porter and in calypso's berth scan; porter's `porterStateDir_resolve` is removed. The names one mise program hands another are `@fnndsc/menu`'s (`ATTACH_TOKEN_ENV`, `TERMINAL_ID_ENV`, `CONSOLE_ENV`, `HOST_CONTROL_ENV`, `DOOR_HOST_ENV`, `BERTH_ANCHORS_ENV`, `BERTH_OUTGOING_ENV`, `BERTH_IMAGE_ENV`); calypso and chell no longer export `ATTACH_TOKEN_ENV`, chell no longer exports `DOOR_HOST_ENV`, brasa no longer exports `URL_DOOR_ENV`, `BERTH_ANCHORS_ENV` or `BERTH_OUTGOING_ENV`. The stratus→porter deploy contract is menu's too (`PORTER_ENV_NAMES`, `BERTH_LAUNCHER_ENV_NAMES`, `PORTER_DEFAULT_PORT`, `BERTH_LAUNCHER_SECRET_FILE`, `BERTH_POLICY_FILE`), so a renamed variable does not compile on one side only; stratus no longer exports `PORTER_PORT` and porter's `PORTER_DEFAULT_PORT` is menu's. The daemon's settings a porter passes through to a session are calypso's list (`@fnndsc/calypso/settings`: `OPERATOR_SETTINGS_ENV`, with the elevation door's names), so a new setting is not stripped. `@fnndsc/menu` exports `bytes_format`, which the DICOM readout and the image bar share; brasa no longer exports its own. In ARGUS every pane finds its template's parts with one finder (`pane_find`), and the roster, a feed's facts and the files pane share one compact size form.

  Nothing is migrated. A setup that ran with an empty `PORTER_STATE_DIR`, or an empty or relative `XDG_CONFIG_HOME`, `XDG_STATE_HOME`, `XDG_CACHE_HOME` or `XDG_DATA_HOME`, kept its caches, records and porter state beside the working folder; it now reads and writes under the home (`~/.local/state/porter`, `~/.local/state/…`, `~/.cache/…`, `~/.config/…`) and finds none of what was left behind. Move those folders, or set the variables explicitly to absolute paths. A relative `PORTER_STATE_DIR` is still taken as given.

- 569270b: stratus no longer reads harbor-oci checkouts: `cluster adopt --from`, `stratus --cluster` and `vm keep` are gone.

  - `cluster adopt <name>` keeps a cluster the tenancy holds by its `mise-cluster` tag, as before; `--from <checkout>` and `--stack-compartment` are removed, and a cluster folder from a checkout is no longer listed.
  - `stratus --cluster <name>=<checkout>` is refused as an unknown option.
  - `vm keep <name>` is removed: a VM build and a ChRIS deploy keep a VM's secrets in the tenancy as they go. A VM whose key the tenancy lacks reads `keyless` until a `vm build` or `chris deploy` from the host that holds the key keeps it there.
  - `@fnndsc/menu`: a cluster summary's `origin` is `built`, `adopted` or `found` (`checkout` is gone; an older daemon's `checkout` reads as no origin, the cluster kept), and `vm keep` is no longer one of `STRATUS_ACTING_VERBS`.
  - ARGUS draws no CHECKOUT badge and no "read from a checkout" note.
  - ARGUS no longer looks for a token handed over a reload: nothing has kept one since a refused attach retries on the same page.

- 17ca76b: The mise shell's line grammar, word rule and shared vocabularies have one owner, `@fnndsc/menu`.

  `@fnndsc/menu` exports the line grammar (`line_scan`, `quoteOpen_find`, `backslash_escapesNext`, `commandList_parse`, `line_commands`, `options_bind`, with `LinePiece`, `OpenQuote`, `LineOperator`, `ListCommand`, `ListCondition`, `OptionShape`, `BoundOptions`); brasa's engine, chell's history, ARGUS's run line and `stratusLine_acts` all read lines by it. `stratusLine_acts` now asks whether any command of a compound line (`;`, `&&`, `||`, `|`) acts, binds option values as the engine does (`--compute --plan` gives `--compute` the value `--plan`; `--` ends the options), and `STRATUS_VALUE_OPTIONS` names the value options of `chris deploy` and `play`. The options whose value is a secret are menu's (`SECRET_LONG_OPTIONS`, `PASSWORD_VERBS`, `secretOptions_list`); brasa marks those declarations `secret: true`, chell's history redacts by the list (now `auth -p` too) and the argv guard reads it. The DAG node statuses that are live and settled (`DAG_LIVE_STATUSES`, `DAG_SETTLED_STATUSES`, `dagStatus_isLive`, `dagStatus_isSettled`), the feed-path grammar (`feedId_parse`, `feedRef_parse`, `feedPath_isData`, `feedProc_path`, `feedData_path`) and stratus's field grammar (`VM_NAME`, `CLUSTER_NAME`, `USER_NAME`, `EMAIL`, `GROUP_NAME`, `HOST_NAME`, `SSH_USER_WORD`, `SSH_KEY_LINE`, `BERTH_CPUS`, `BERTH_MEMORY`, `sshUser_isAdmissible`) are menu's too.

  Breaking: brasa no longer exports `semicolonParser` or its quoting module (use menu's `commandList_parse` and quoting), `word_quote`, `aclTarget_resolve`, `xattrTarget_resolve` or `feedId_parse` (use menu's `feedRef_parse`); a word brasa writes back (echo, `command`, grep's host line, a diagram's argument) is bare by menu's `word_write`, so `%1`, `@x` and `-rf` are now quoted and `a=b` is bare. stratus no longer exports `VM_NAME` or `CLUSTER_NAME`, and its `options_read` stops at `--`. A VM name ending in `-` (`web-`) is refused everywhere; ARGUS counts `waiting` and `registeringFiles` nodes as live, and opens a shared feed's node data under its owner's home. `USER_NAME` refuses a name beginning with `-` or `@` (a name is an operand of `chris user add`, so `--on` would read as an option); stratus and ARGUS say so. An existing CUBE account whose name begins with `@` or `-` can no longer be named by `chris user mod` or `chris passwd`. cumin's `path_extractFeedID` reads `feed_N` only under `feeds/`, in `/proc/jobs/` or bare, as menu's `feedId_parse` does, so a user folder named `feed_7` no longer counts as a feed for listing invalidation or `plugin` continue.

  Upgrade chell and brasa together: a host line's grant string (`command …`, grep's host line) now quotes a word beginning with `-`, `%` or `@` and such a `-e` value, so a chell and a remote brasa on different releases name the same line differently. The mismatch fails closed: the grant is asked again or refused, never widened.

- 4cac85a: Every record a session keeps is written by one writer, durably, and a kept VM's spec now lives in its state.json.

  `@fnndsc/fond` exports `recordFile_write` and `recordFile_writeAsync`: a fresh short temporary beside the record (`O_EXCL|O_NOFOLLOW`, never one already standing, removed on a failure only because this writer made it), the mode set exactly with `fchmod` unless the caller leaves it to the umask, the file synced, renamed over, and the folder synced; a folder sync that fails reports the commit as unconfirmed instead of throwing. The job runner's records, stratus's kept folders, chell's door tokens, cumin's checkpoints, salsa's pipeline packages, a berth's state and porter's identity files all use it, and `ownFile_write` is its checks over it. Each run of a job now writes its own log (`<source>/logs/<run>.log`, named by the record's new `log`): a restart opens its new log for appending before anything else (so a logs folder it cannot write refuses with the record and the old log untouched), saves its record, and a run picked up again after a daemon restart makes its logs folder again if it is gone; it and removes the previous run's log by that exact name only once the save is confirmed on disk, so a failed restart changes nothing and nothing is ever swept; a record written before keeps reading `<id>.log`; a record whose source or id is not its file's, or whose `log` names no run, is left alone with its files, and a log that cannot be read is said so and kept. A stratus cluster, network or VM keeps its spec inside `state.json` beside its state, so a declaration is one write and every writer of a record carries the spec forward; `cluster new` on a kept cluster, a VM found in the tenancy and a VM adopted from the vault each declare in one write (`ClusterStore.spec_declare`, `SpecStore.declare` with `at` and `record_change`). At daemon start (not when a backend is made) each kept folder's legacy `spec.yaml` is folded into its `state.json` once, by the folder's own name; a folder whose document names another, holds a different spec, or whose legacy file is not UTF-8 text is reported on the daemon's error stream and left as it was, a record the settle cannot read is refused and never quoted, a root that cannot be listed is reported and the other roots settle on, and a legacy file is removed only when the document read back holds its exact bytes. An explicit declaration whose write is confirmed retires the folder's legacy `spec.yaml` itself; a declaration adopted from the tenancy or the vault (`SpecStore.declare` with `adopted`) never removes it. A cumin roster or a salsa package store whose commit is unconfirmed removes no shard and stays due to be written again, and a removed cumin feed's shard goes only in a confirmed roster's sweep. A daemon older than this change reads a settled folder as having no spec.

- 1a09210: A session reads or writes its host's disk only when started with the files tier of host control. Under a daemon without `--host-control=files`, these are refused by name where they used to act on the daemon's disk: `>` and `>>` (refused before the command runs), `play` of a manifest that is not one of the session's own files, `touch --withContentsFromFile`, `plugin sync`, `plugin validate` and `plugin add --json` on a host path, chili's `path upload`, `path download`, `chefs upload` and `files create --from-file`, and stratus's `--admin-password-file` and `--password-file`. A local shell is unchanged: its disk is its operator's. `play` now tells three things apart: a manifest that is not there, one the session's files refused or could not serve (said as that, with the disk not looked at behind it), and one beside the engine that the tier does not allow. In stratus, a script in the library (`/scripts/...`) plays with no tier; a path in a checkout on the daemon's host needs it.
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

- 2017b1f: Keeping a VM's secrets in the tenancy no longer makes a new version of a secret whose content has not changed.

  Every write of a kept secret made a new version, and the cloud holds thirty at a time: a secret reached that limit and could not be written again. A write now reads what the secret holds first and writes only a difference; a secret that cannot be read is left as it is and the keep fails, since writing it unread is how versions are spent. `vm build` still goes on when what is declared cannot be kept first, and now says so in its output with the cloud's reason, where it said nothing. The write is bound to the version it compared, so two writers of the same content, or a write whose reply was lost, make one version between them. What a failed keep says is composed from names and status numbers only, never from an error that may quote what was kept.

- 8431c66: A machine whose key sits in a folder with a space, a quote or a percent sign in its name can be reached.

  `vm shell` prints a line that works as printed.

  How: the arguments stratus gives `ssh`, and the line `vm shell` prints, wrote the key and host-key paths bare, three readers deep: OpenSSH's own option words, its percent expansion, and the shell it hands `ProxyCommand` to. Each is now written for its reader (`packages/stratus/src/vm/quoting.ts`): an option value in OpenSSH's double quotes with its percents doubled, each word of the proxy command quoted for the shell and its percents doubled again, the tokens that are meant (`%h:%p`) left as they are. The key is named by `-o IdentityFile=` and the bastion's port by `-o Port=22`; `-i` cannot carry a path with a percent in it. A path holding `${` is refused by name: OpenSSH expands it from the environment and offers no way to write it literally. The printed line is the engine's own arguments, each written as a word of a shell. A plugin source or ref that holds shell grammar reaches `plugin sync` as one value. The two copies of the VM-shell quoting in stratus and the two of the host-shell quoting in brasa are one each.

- 4f6862c: A teardown asks its name typed back, and a cluster build wears YES · BILL, by what the question is for, not its words.

  Rewording a stratus question no longer changes how a screen offers its answer. `vm teardown`, `net build`, `net teardown`, `cluster teardown` and the three questions of `cluster build` (what it makes before billing, resuming a billing build, starting billing) each carry a purpose and the name of what they act on; `repl_question` takes the same `about` its siblings take. `STRATUS_PROMPTS` in `@fnndsc/menu` says what a yes to each does (destroys, bills, acts) and which name is typed back; the script screen's strip and the TD controller's read it, and their patterns over the words are gone. A network built now reads in the plain tone (nothing a network is made of bills), and the question that makes a cluster's free things before billing reads YES, not YES · BILL.

- 4f6862c: A READ session holds exactly what the engine refuses: `vm keep` and `chris plugin sync` no longer stand as if they ran.

  Which stratus lines act outside this host was said twice: by a pattern in ARGUS and by a check inside each verb, and the two had drifted. Both now read one list in `@fnndsc/menu`, `STRATUS_ACTING_VERBS`, with `stratusLine_acts`. Each stratus verb that refuses in READ asks `tierRefusal_get` by its name in that list, so a verb missing from it does not compile; the refusal reads as before.

- 1662780: A page somewhere else can no longer act on your session through your browser, and passwords can be tried only so often. A browser sends the door's cookie with any request to the door, whoever wrote the page that made it; porter acted on that cookie alone. It now takes a request that changes something on the cookie, a login by password, and the upgrade that opens a session's wire only when the request's `Origin` is the door's own, and answers 403 otherwise, saying what it answers as. A program with a door token and no cookie is not asked.

  **A porter behind a reverse proxy must be told its public address**: set `PORTER_PUBLIC_ORIGIN` to what browsers type (`https://porter.example.org`; several are comma-separated). Unset, the door answers only as `http://127.0.0.1:<port>` and `http://localhost:<port>`, and every login made through the proxy is refused with a line that says so. porter prints the origins it answers as when it starts. Set `PORTER_TRUSTED_PROXIES` to that proxy as well (`loopback` when it runs on the same machine; an address or a CIDR range otherwise): the door no longer believes `X-Forwarded-For` or `X-Forwarded-Proto` from whoever connects, and without it every visitor is counted as the proxy. `chris deploy` with a porter writes both settings itself.

  calypso asks the same of an attach: no `Origin` (a program), the daemon's own page, or an origin named in `CALYPSO_ORIGINS` (a development server on another port). A download is stopped by `POST`; a `GET` of the stop address is answered 405. ARGUS sends the `POST`.

  chell says the door's origin on its password logins and on the wire, so an older chell is refused by a newer door at a password login and at attach: upgrade chell with the door. A login with a door token is not affected at the login, and is at the attach.

  Failed password logins are counted: ten a minute from one address and five a minute against one name, taken up before CUBE is asked; past that the door answers 429 with `Retry-After`. Only a password CUBE refused counts: CUBE being down or unreachable holds nobody. Device codes: ten a minute per address.

- 616b812: A session no longer starts docker, or reads a key file or a checkout, on its host unless its operator granted that tier.

  How: a new surface capability, `engineProcesses`, is true for a person's own local shell and, for a daemon, only with the `shell` tier of host control; an attached surface cannot raise it. `plugin add` of an image gives salsa a docker runner only then, and salsa starts none on its own (`plugin_add`'s runner is optional; chili's own command line trusts docker for its process with `hostDocker_trust`). `--ssh-key-file` and `cluster adopt --from` are refused without the `files` tier before the path is touched. `scripts add` and `scripts pull` (git), `vm shell` (ssh-keygen and its session) and chili's `path scan --mermaid`/`--save` and `man doc --browser` need the `shell` tier too; a session without it still lists, opens and plays scripts already there. chili's command is now `dist/bin.js`: importing chili runs nothing. The refusals (`hostDisk_refusal`, `hostProcess_refusal`, `hostTasks_refusal`) now live in `@fnndsc/brasa`'s `core/hostGate`; `lint:hostgate` lists every engine source that imports `fs` or `child_process` with its reason.

- de44333: Passwords and tokens go only to the CUBE they were meant for, never to an address it points elsewhere. When stratus reads a ChRIS's accounts page by page with the admin's credentials, each next page is resolved against the page it was named on (a link with only a query keeps that page's path) and asked of the configured CUBE address with only the resulting path and query; a next page that would land on another host, or that names a page already read, is refused and the accounts are reported as not read; a blank next link ends the walk; and a redirect is not followed. Porter's login posts the password to CUBE's `auth-token/` without following a redirect (a 307 or 308 would have sent the password on): a redirect is reported as CUBE not answering. A login waits at most 15 seconds for CUBE, as the admin check does, and a login whose answer stalls or is unreadable after CUBE accepted it is reported as CUBE unavailable rather than as an internal error. Salsa's unused `pipeline_getContent`, which sent the token to any address it was given, is removed; read a pipeline's source with `pipeline_sourceGet`.
- 2fec463: A zone, compartment, tag namespace, vault, key or secret on a later page of the cloud's answer is now found.

  Ten OCI list calls in the build and the keep read only the first page of the answer, so a thing on the second was taken as not there: a compartment could be made twice, a vault or a key made beside the one already kept, and a bucket's links left behind so the bucket could not be removed. Each call now follows the next-page token to the end, through `pages_drain`, which moves to its own module.

- 346dc21: One grammar reads terminal escapes everywhere: a code cut across two writes or an OSC link no longer leaks into words.

  `@fnndsc/menu` holds the escape grammar, one ECMA-48 state machine: CSI and its one-byte C1 form, OSC to BEL or either ST, DCS, SOS, PM and APC to either ST, charset and two-byte escapes, CAN and SUB aborting, a long string control discarded with bounded memory, its kept payload counted in the UTF-8 bytes of whole characters. An SGR's `:` subparameters keep their structure, so `38:2::255:0:0` draws red and `4:0` ends an underline (`4:2`–`4:5` draw double, curly, dotted and dashed ones); a character cut between a surrogate pair's halves, or with a sequence between them, is handed over whole; chell's row counter counts what the terminal is actually handed; a byte stream keeps a leading U+FEFF as the string face does. It reads a whole text (`ansi_strip`, `ansi_width`, `ansi_present`, `ansi_tokenize`, and `ansi_renderHtml` rebuilt on it) or a stream (`AnsiTokenizer` for typed tokens, `AnsiPlainStream` for words, from strings or UTF-8 bytes), and a text reads the same however it was cut; `textChunkings_list` and `byteChunkings_list` give a stream reader's tests the cuts. It also states the terminal state mark (`TERMINAL_STATE_OSC`, `TerminalState`, `terminalState_render`, `terminalState_parse`, `terminalState_isRunning`) that chell writes and ARGUS reads. The engine's pipe and tee boundary, a joblet's log (each channel its own stream), `ls`, `lolcat`, the notes, stratus's plugin rows, the daemon face's and console cage's log (each stream read on its own onto the one screen line, the line not yet ended replayed at the final handover), chell's row counter (a cursor save and restore read where they stand, wraps as an autowrapping terminal makes them) and widths, porter's boot rows and a stopped berth's last words (read from the engine's frames in order, each stream decoded whole), chili's widths, and ARGUS's readings, script and TD screens, trek bridge and console stream all use it. brasa no longer exports `ansi_strip`, and ARGUS's `answerModel` no longer exports `ansi_strip` (take menu's). A listing look (`ListingLook`, `@fnndsc/fond`) now measures its own coloured names (`name_width`), so fond reads no escape itself. A colour set on one line of the ARGUS console now goes on into the next, as on a terminal. `npm run lint:seam` refuses an escape pattern outside menu's grammar, and an inline comment cannot excuse one.

- 51522c9: A first cluster build in READ is refused before it asks or writes anything; the password door is the same on every screen.

  `cluster build` in a READ session now refuses before its first question: nothing is accepted, no lock is kept in the tenancy and no account is asked for (a build already running is still followed). The page's own password control for raising a session, in its own words, now stands on the script screen, the TD controller and the console as it did on the VM controller; a hidden question from the session never takes its form, and a `stratus oci manage` relayed from a shell elsewhere is refused with a note instead of asking here. `chris deploy … --plan` and `play … --status` no longer count as acting, and lines are read by the engine's own word splitting, quotes and all (`STRATUS_READ_FORMS`, `stratusActingVerb_find`). The host-settings-only `vm build` question carries its own purpose (`stratus.vm.build.host`, nothing bills), and `rm -i` asks as a removal (`fs.rm`), so a screen draws it as destroying. `stratusPrompt_get` is now `promptEffect_get`.

  Second review: in READ a `cluster build` on a build already running only watches it (no account asked or kept, no billing recorded, nothing started or resumed). A desktop loaded or a view replayed by a relayed line stays relayed, and a relayed `stratus oci manage` refusal reaches the shell as a failure. With the terminal console and no takeover, the door stands on a sheet over the stage, the console drawer opened. `play … --dry-run` stands in READ like `--status`.

  Third review: the question sheet over the stage has one owner, so a question it displaces is settled as cancelled, never left waiting; and a relayed line's status comes from its run (a refused MANAGE stops a desktop's replay there and fails the load), never from matching its words.

- bf4506b: Close Round 3 audit findings across script resolution, alias invalidation, grant writes, seed status, and CLI exits.

  - **`@fnndsc/chell`**: `script_execute` canonicalizes the verified local script path with `realpathSync.native` so symlinked parent components followed by `..` prove and play the exact physical script file opened on disk.
  - **`@fnndsc/cumin` & `@fnndsc/brasa`**: `ListCache` exposes `stamp_isStale` and `resolvedPath_get` publicly, persists and restores optional `resolvedPath` targets across listing checkpoints, and evicts or dirties matching alias entries when `cache_invalidate`, `cache_invalidateTree`, `cache_markDirty`, or feed-roster invalidation touches the underlying store folder or feed.
  - **`@fnndsc/porter`**: `GrantStore.file_write` writes `door-grants.json` through `recordFile_writeAsync` so `0o600` permissions hold under restrictive umasks (`0o777`), and `HitLimit.hit_wait` shares the full-table admission check (`full_wait`) with `hit_take`.
  - **`@fnndsc/stratus`**: `seedJob_wait` and `seedResult_summarize` validate Kubernetes job `succeeded`/`failed` counts as nonnegative `int32` integers and honor terminal `Failed=True` job conditions before issuing a provisioning receipt.
  - **`@fnndsc/chili`**: `run`, `FileGroupHandler.files_share`, and `FileController.files_share` record a nonzero `process.exitCode` via `chiliExitCode_note` only on standalone CLI invocations outside `chili_capture`, so embedded `run_capture` callers never have their `process.exitCode` overwritten.

- d280b00: Nothing changes in what stratus asks of the cloud or says: its longest functions are split by what each part owns.

  The OCI calls are grouped by service, each factory making its clients in the order it did; the SDK's clients one per service and region live in `cloud/oci/clients.ts`. The keep's vault, key and secret steps are functions over one record of its clients. A ChRIS deploy is its sequence of phases, each awaited where it ran; the compose file is CUBE's services and the door's. `vm` keeps its verbs: bringing the cache in line with the tenancy moves to `vm/truth.ts`, pricing to `commands/vmCost.ts`, and `vm build`'s question, plans and applies are helpers of their own. The cluster store and the networks' and VMs' stores share one kept-folders base. Tests pin every OCI request, the deploy's lines in order and the compose file's text.

- d2be029: Stratus command, script and backend functions are split into named steps, and `--profile` rejects inherited keys.

  The command Context in `backend.ts`, the policy keys and source folder checks in `scripts/library.ts`, the line-status readers in `commands/lineStatus.ts`, and the command handlers in `commands/build.ts`, `commands/chris.ts`, `commands/cluster.ts`, `commands/net.ts`, `commands/teardown.ts`, `commands/verify.ts`, `commands/vm.ts` and `commands/vmCost.ts` each name their steps in helpers of their own, with `Object.hasOwn` guarding profile and verb lookups so inherited keys like `constructor` are refused. Every cloud call, prompt, order of operations and output line for valid commands is unchanged.

- 3416bee: Nothing changes in what stratus asks or says: its cluster, VM, cloud, ChRIS, kube and VFS modules name their steps.

  The cluster readout, discovery, build, spec, expect and verify helpers (`cluster/`), the VM resize judge, host, spec, truth, takeover and keep helpers (`vm/`), the fake and OCI cloud drivers and builders (`cloud/`), the ChRIS plan, live and deploy runners (`chris/`), the kube seed and kubeconfig readers (`kube/`), and the tenancy VFS node resolvers (`vfs/`) each name their steps in helpers of their own. Every cloud call, order of operations and output line is unchanged.

- c72bd18: Internal: code that nothing called is gone, and nothing anyone runs behaves differently.

  fond no longer exports `placed_isOwn`, which no package used. The rest was never reachable from outside its own package: cumin's job monitor and activity class, chell's old `chell.ts` barrel, salsa's second PACS result decoder, brasa's wildcard shim and the wildcard expanders only its tests called, stratus's per-command `*_run` wrappers (its tests now declare the command and run it the way the shell does), and options and hooks no caller set. A porter launcher start checks a cohort with one function, and a followed start still refuses a bad one with 400 before its stream begins.

- 4fce5df: A malformed plan, keep, verify, manifest list or Red Hat answer is refused by name, never cast and failing later.

  Every document stratus did not write itself (a plan kept on this host, a keep in the tenancy's vault, the last verify, the platform manifests, ChRIS's secrets, a Terraform state, Red Hat's and GoDaddy's answers, what a program on a VM printed) is now read through a schema in the module that owns it, naming only the fields read and keeping the rest. One that does not read is refused naming the document and the field, never quoting it; a list of hosts, manifests or records is read row by row, a malformed row left out; and the nulls Red Hat answers for a new cluster (no status words, no progress yet) read as absent. A `state.json` kept here that is no JSON object naming what it keeps is refused by its file, never quoted. stratus now depends on zod.

- 0e565a4: Whoever is connected now is who every request is made as, and whose answers are kept. A transfer made under `sudo` no longer leaves later transfers running as the administrator, and after `connect` as another user, or to another CUBE, nothing is sent with the first user's token or answered from what the first user was shown (`/bin`, listings, the job tree, tags, PACS facts, the query index). Logging out drops the client as well as the token.

  How: cumin's transfer, feed, plugin, resource and file-browser classes ask the connection for its client each time and keep none. A change of identity (a login, a context that names another user or CUBE, a logout) is numbered, in `@fnndsc/cumin/identity-epoch`: the caches empty themselves at each change, take a fill only from work begun under the identity now connected, and neither answer nor keep anything for work done as another user. A line of input is begun as one such piece of work through a new optional `Backend.work_run` in brasa, and the boot warm-up is another. Checkpoint watchers and the query index's flush at exit stop writing under an identity's name once another has connected.

  Also: two downloads at once each report their own reason when CUBE refuses them; a folder's record is kept under one spelling of its path (`home/a`, `/home/a` and `/home/a/` are one), and deleting a folder by path no longer waits out its timeout on a remembered copy; two commands captured from chili at once no longer take each other's output; and a pause in a VM build no longer leaves a listener behind on the build's signal each time it ends.

- Updated dependencies [8d93d31]
- Updated dependencies [80811d8]
- Updated dependencies [730da29]
- Updated dependencies [9ad35e1]
- Updated dependencies [ed2170f]
- Updated dependencies [c7c235e]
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
- Updated dependencies [8e5aff5]
- Updated dependencies [2f75ae6]
- Updated dependencies [139ec23]
- Updated dependencies [0771098]
- Updated dependencies [bc7547c]
- Updated dependencies [f8d3757]
- Updated dependencies [9b74e1e]
- Updated dependencies [26419a8]
- Updated dependencies [203df58]
- Updated dependencies [2691e29]
- Updated dependencies [d2b8904]
- Updated dependencies [eb27b1b]
- Updated dependencies [8f55f29]
- Updated dependencies [ad62d9c]
- Updated dependencies [1a2d858]
- Updated dependencies [2fc15cb]
- Updated dependencies [e887420]
- Updated dependencies [8c9b531]
- Updated dependencies [23f3fdf]
- Updated dependencies [fe49411]
- Updated dependencies [569270b]
- Updated dependencies [cbe6af3]
- Updated dependencies [26419a8]
- Updated dependencies [2f75ae6]
- Updated dependencies [346dc21]
- Updated dependencies [17ca76b]
- Updated dependencies [4cac85a]
- Updated dependencies [9b74e1e]
- Updated dependencies [51522c9]
- Updated dependencies [bf4506b]
- Updated dependencies [9232cf1]
- Updated dependencies [4f6862c]
- Updated dependencies [e273b98]
- Updated dependencies [1a09210]
- Updated dependencies [dfac9b3]
- Updated dependencies [c72bd18]
- Updated dependencies [4ea7c28]
- Updated dependencies [6ccc4ab]
- Updated dependencies [12fd337]
- Updated dependencies [aa0f895]
- Updated dependencies [0e565a4]
  - @fnndsc/fond@0.7.0
  - @fnndsc/calypso@0.30.0
  - @fnndsc/brasa@0.58.0
  - @fnndsc/menu@0.42.0

## 0.20.0

### Minor Changes

- 6ed12c8: Every stratus command checks its line before it runs; Tab completes its options, clusters, VMs and networks.

  `cluster`, `capacity`, `spend`, `net`, `vm`, `chris` and `scripts` are each declared in one record, in their own modules: grammar, argument kinds, handler, holds and help together, as brasa's commands are. A line is parsed with GNU `getopt_long` rules against the grammar before anything runs, and a bad one is refused in the parser's words with a usage generated from it; `help`, completion and the tool schema read the same record. stratus registers its own argument kinds through the backend seam: `cluster`, `vm`, `network` and `chrisProfile`, each completing from what the session keeps. `capacity` and `spend` still hold nothing of the session.

  What changes on a line:

  - an unknown option, a missing operand, an extra word and a word that is no subcommand are refused by the parser (`cluster: adopt: unrecognized option '--colour'; usage: …`) rather than in each command's own words;
  - `cluster protect <name> maybe` and `vm protect <name> maybe` name the values the setting takes (`on`, `off`);
  - `net <name> <word>`, `vm <name> <word>` and `cluster <name> <word>` refuse the extra word rather than reading the first as a verb;
  - `vm cost --memory 16` with no VM says the options need a VM to price;
  - `chris user mod … --password-file` is refused naming `chris passwd`;
  - `vm shell --print` is taken (as before) and documented.

  For a host embedding stratus: `CLUSTER_HELP`, `CAPACITY_HELP`, `SPEND_HELP`, `NET_HELP`, `VM_HELP`, `CHRIS_HELP` and `SCRIPTS_HELP` are gone (each command's prose is in its declaration: `clusterCommand_make(context).help`); `stratusCommands_make` returns a group of `declarations`.

### Patch Changes

- Updated dependencies [cb1f929]
- Updated dependencies [4550d33]
  - @fnndsc/brasa@0.57.0
  - @fnndsc/calypso@0.29.15

## 0.19.1

### Patch Changes

- Updated dependencies [b3e5de6]
- Updated dependencies [63aa4a4]
  - @fnndsc/brasa@0.56.0
  - @fnndsc/calypso@0.29.11

## 0.19.0

### Minor Changes

- c0990b3: A ChRIS deploy with a porter always installs the latest published porter; no porter version is pinned in stratus. `chris deploy --porter` installs `@fnndsc/porter@latest` into `stratus/porter:latest`, built on the VM without Docker's layer cache, so every deploy takes the release npm names at that moment, with the calypso, chell and ARGUS it brings. The version installed is read back from the built image and kept in the record as `porterVersion`, which `chris status` shows. Because each such deploy rebuilds porter, its plan always names the restart (`porter (rebuilt from the latest release; <version> runs now): its open sessions end`) and asks first. The image a newer build replaced is removed once nothing runs from it. With berths, the berth image porter names is a tag (`mise-berth:latest`), no longer required to be by digest, and is pulled at every deploy. `PORTER_VERSION` is gone from `chris/profiles`; `PORTER_DIST_TAG` names the npm dist-tag.

## 0.18.3

### Patch Changes

- Updated dependencies [a208b87]
- Updated dependencies [ed9d36b]
- Updated dependencies [9a86ebe]
- Updated dependencies [021109c]
  - @fnndsc/brasa@0.55.0
  - @fnndsc/calypso@0.29.8

## 0.18.2

### Patch Changes

- 6770c9a: A ChRIS deploy installs porter 0.11.1, whose berths run the calypso and chell that porter depends on.

## 0.18.1

### Patch Changes

- 5b2eff4: A ChRIS deploy installs porter 0.11.0, so HOST ACCESS reads each person's berth from the deployed porter.

## 0.18.0

### Minor Changes

- 6223aeb: Each berth's CPU and memory limits are set at deploy, with `--berth-cpus` and `--berth-memory`. The berth launcher restarts when they change. The berth capacity rule (the host's memory less the profile's floor, divided by one berth's memory; a berth's CPUs are a cap on shared CPUs, not counted) moves to menu, shared by porter and ARGUS, and `chris status` carries a ChRIS's berths and their limits. A deploy refuses a berth memory the machine cannot hold above the profile's floor and `--berth-cpus` above its vCPUs, and restarts the launcher by the policy file on the machine rather than the record.
- fe455c9: A ChRIS's status reads each person's berth through porter, with the admin's credentials, beside the accounts. A berth is running with its CPU and memory, or stopped with the home kept; when porter cannot say, the status says why (an older porter names its version). A porter that starts no berths has answered, and the status says berths are off rather than not read. The live read carries `berths`, `berthsWhy` and `berthsOff`, all optional in the menu schema, so an older daemon and a newer ARGUS work together either way.

### Patch Changes

- Updated dependencies [6223aeb]
- Updated dependencies [fe455c9]
  - @fnndsc/menu@0.41.0
  - @fnndsc/brasa@0.54.3
  - @fnndsc/calypso@0.29.7

## 0.17.1

### Patch Changes

- f19cdb7: A ChRIS deployed with a porter now gives each person a berth of their own, unless `--berths off`. It puts up porter 0.10.0.

## 0.17.0

### Minor Changes

- 750a7ac: A ChRIS with a porter can give each person's session a berth of their own, set by `chris deploy --berths on|off`. The deploy reads the group that owns Docker's socket and gives it to the launcher alone, a service on no network that answers porter on a unix socket in `berth/run/` with a secret both read from a 0600 file the image's `node` user owns. It reads the berth image porter's release pins, pulls it by digest before anything waits on it, waits for the launcher's health, and records `berths` and `berthImage` on the VM. Turning berths on or off is a change in the plan and restarts porter, ending its open sessions. Each berth reaches CUBE by its public name at cube-net's gateway. `--berths on` is refused while the porter this stratus pins (0.9.13) predates the launcher, and without `--porter`.

## 0.16.0

### Minor Changes

- 0f87832: A machine's controls offer only what can be done, and its ChRIS's profiles and users are listings you edit in place. On a machine that stands the disk and data sliders and boxes start at what runs (ONLY GROWS) and the OS is fixed; ADD SERVICE offers only kinds and ports that can be added and says what it still needs (22 is SSH, a port open already, a name or key it cannot take). CHRIS lists every profile stratus knows with what it puts up and what it needs: MINIMAL can be chosen, COMPLETE is shown as not built yet. ITS USERS lists CUBE's accounts with their UID, GID, groups and email (the password never shown); a new user is a new row, groups are chosen from the ones CUBE holds, and every edit collects into one change block whose APPLY runs each in turn, the engine asking each. `chris user add` takes `--groups`, the new `chris user mod` changes an account's email or groups, and `chris status` reads each account's id and groups. A change only the engine refuses is listed with its reason and left out while the act carries the rest; a button that cannot be pressed is not drawn, and the note under one stands only while it can be pressed.

### Patch Changes

- Updated dependencies [0f87832]
  - @fnndsc/menu@0.40.0
  - @fnndsc/brasa@0.54.2
  - @fnndsc/calypso@0.29.6

## 0.15.0

### Minor Changes

- 8f565de: A machine's seats are SPEC, SERVICES and CHRIS: ports and public SSH as services, a ChRIS with its accounts in one pane. SERVICES opens and closes ports with one BUILD, and public SSH for an administrative Linux user (`vm new --ssh <port> --ssh-user ops --ssh-key-file <key.pub>`, key-only, with sudo; `--ssh off` keeps the user and key), set up on the machine over the bastion by a new host step that also admits the declared ports in the machine's own firewall. CHRIS draws the line beside what runs, what a replay does, RUN and its accounts; the VM LOG is shut to its newest line until pressed; SPEC's levers take the width while a build runs. Declaring a VM again no longer marks its ChRIS changed, a replay with no recorded versions says what it does, and the tenancy's vault keeps the newer deploy record.

### Patch Changes

- Updated dependencies [8f565de]
  - @fnndsc/menu@0.39.0
  - @fnndsc/brasa@0.54.1
  - @fnndsc/calypso@0.29.5

## 0.14.1

### Patch Changes

- c40bbf2: The VM screens show one header band, the machines as a listing, SIZE as one pane, and a build as one visible run. The header no longer repeats the body: it names the machine, its condition, the mode, its cost now, what runs and the lock. MACHINES lists every machine with its columns and opens one on a press; the legends and the MACHINE seat are gone. SIZE puts each lever's share of the cost beside it, the whole change under them, and a BUILD that names the change and its price. A build draws its steps (plan data, plan machine, the question, apply, grow) with the time so far and its outcome, follows its task without a press, and logs to the VM LOG alone; the password that raises a READ session is asked in plain words. vm build asks plainly and once: the change, whether it reboots or grows online, the bill before and after a month, and that a NO builds nothing; the log keeps the answer, not the question again. stratus passes on only what a Resource Manager job does, never Terraform's set-up, and an empty job log no longer prints undefined.

## 0.14.0

### Minor Changes

- 77dacda: A ChRIS that stratus deployed is filled from the plugin index with `chris plugin sync --on <vm>`, run by its own chell.

  The plan is read on the VM first and asked about here with its counts (what it adds, what is there already, what it reports and never touches); a yes applies it pinned to the commit the plan read, each plugin's line in the task's log, and a replay with nothing to add asks nothing. The admin's password is read on the VM and exchanged there for a token, so it never leaves the VM. A deploy now installs porter 0.9.13, whose chell (5.20.0) is the first with `plugin sync`; a store on an older one is refused, naming the deploy replay.

## 0.13.1

### Patch Changes

- Updated dependencies [de5a6bf]
  - @fnndsc/brasa@0.54.0
  - @fnndsc/menu@0.38.0
  - @fnndsc/calypso@0.29.4

## 0.13.0

### Minor Changes

- a00da3e: A ChRIS's status says what runs, read from it, and a deploy over one says what it would restart and asks first.

  `chris status` reads each deployed ChRIS over HTTPS (CUBE's answer and whether the admin signs in, its accounts every page, porter's health, open sessions and version), with when, in its text and its model. A deploy keeps the CUBE image and porter version it put up; `chris deploy … --plan` says the changes, the restarts and the porter sessions a restart ends, acting on nothing; a replay that restarts or changes anything asks with all of it. The `vm status` row carries the instance's id.

- 3636084: A cluster's build asks before it makes anything, and both its questions price what SIZE priced.

  `cluster build` asks first, before its first step, with everything it makes before it bills (the compartment, the records at Red Hat, the discovery ISO and its public link, the plan) and the rate it would bill at; a NO makes nothing. Billing is asked again before infra-apply with the plan's count. Both price a spec whole: compute and memory, the boot and ChRIS volumes, the load balancers. A cluster built here is counted in its compartment on `cluster status`, with when. A network keeps the CIDR its build made; a new CIDR on a built network says what it would replace as it is declared; `net status` answers a model of what stands.

- 6566de4: A VM's or a cluster's lock is kept in the tenancy, so a lock set on one host holds on every host. It carries when it was set, and stops a teardown from another host. `vm protect` and `cluster protect` write it to the vault from a MANAGE session (a READ session sets it on its host only and says so); every listing reads it back, and a teardown reads it again before it acts. `vm status` and the cluster summary carry `lock {at, kept}`; the VM and TD screens say where the lock is kept and when it was set, and in a READ session declaring a VM and setting a lock raise to MANAGE first.
- f6424bc: A network's range is read from its VCN, and a cluster's steps are drawn against what its compartment holds. `net status` carries `stands {cidr, at}` and `net build` answers with the VCN read back; the network seat draws the VCN's range with when. The TD controller marks each step that makes something in OCI with what the tenancy holds of it, and a step done of which it holds none as the disagreement.
- 2f4f3b3: A refused line, an answered no and a torn-down thing are rendered where they happen, not left to the log. A refusal is said in its seat with why until the seat sends again; a no is said as declined; a cluster teardown refused for its unreadable volumes is kept on its record so the guard says it coming back. A VM whose machine is gone is offered only what is left to undo; PULL, each source's clone head and SPEND's answer stand in their panels with when.
- a9925d7: Receipts are read after the act, and commits that write a record alone say so. A VM build or teardown re-reads the tenancy before it answers; an adopted cluster keeps what the cloud attested; a cluster torn down whole stays listed as GONE; billing starts with the billing step. DECLARE, SAVE, PULL and ADOPT stand apart from the commits that bill and say they build nothing, with their receipts in place; KILL leaves its receipt, and + NEW's BUILD waits for its price.
- 38474eb: What stands is read mid-act, and every panel says what it would undo and what it last did. A VM's row carries the act in flight and what runs even mid-build; a cluster's build keeps its born lock in the tenancy. A torn cluster's steps read as gone; the script screen reads its ChRIS and VMs, holds a network's teardown while a VM stands on it, and says what each undoing stops billing. SAVE, PLAN and ADOPT leave their receipts in place, and a running line reads RUNNING.
- 90b360f: A build asks for what it is about to make once that is planned, and its question names what it already wrote. A first VM build asks again before its machine, once the machine is planned; every build question names the declaration already written; KILL says it was sent and reads the task again until it stops, with the other verbs held while it runs. A torn cluster answers by name with where its loop ended, and a teardown line seat says what goes and what it stops billing.
- 13842b6: A question asked while its screen was away stands again when the screen opens, and a no is a choice, not a failure. The script and VM screens hold their line's question until they reopen, say RUNNING while it waits, and give a refusal the session's own reason. A line answered no stops a play quietly and is said as declined; the TD teardown's question names what goes and what stops billing; + NEW's price redraws as it arrives; the lock's words say what lifting it writes; a resize names its ports.
- 4e2ce55: A question answered on a screen that did not send its line reads its task as running, and stands over its own seat. Commits wait while a step's task runs; a line whose question stands reads ASKING on its seat and rail. A teardown line says what goes and what it stops billing; a network's TEARDOWN says what it removes and why it is refused, beside it. An edit shows each changed line against the copy as read; a seat's output says which line printed it and when; the header names whose cost it shows; ADOPT's next step names the host folder. The fake's applies can be slowed (STRATUS_FAKE_APPLY_TICKS).
- d4a8892: The script screen renders what runs beside its VM seats and an edit as its difference against what stands. VM seats read `vm status` (RUNS, BUILD WOULD, the lock with where it is kept, undoings only for what stands); `vm protect` and `vm teardown` lines wear a standing; an unsaved edit is read as the screen's text, SAVE appears at once, and a network's line shows its range as it stands → the line's.
- e20fe22: What stands is priced as it runs, read from the tenancy, never as it is declared. `vm cost` bare reads the tenancy first and gives each VM `runs {rate, at}`: the parts that stand, a torn-down machine billing nothing and its kept data its own. The header's STANDS NOW draws that with when it was read, the declaration on its own row when it differs; a machine's screen prices that machine, the dashboard tile bills what runs, and a cluster built here is priced from its record's compartment.
- 2285cce: What a VM runs is read whole from the tenancy: its open ports, its data's backups and its OS, beside its sizes. `vm status` and the row's `stands` carry `open`, `backup` and `os`; a build line and BUILD WOULD compare each with what is declared; SIZE draws RUNS beside the ports, backups and OS, MACHINE's OPEN is what the security group opens, and TEARDOWN's blocks say whether each part stands as the tenancy answered, with when.
- ecb4a20: A VM's declaration is kept in the tenancy, and `vm status` says what runs, read from the cloud, beside what is declared.

  From a session with the tasks tier, `vm new` keeps the declaration in the VM's vault secret with when it was made, and `vm build` keeps it before it plans; a READ session keeps it on its host and says so. Every keep merges with the vault's (a host lacking the VM's key or ChRIS never drops them; the newer declaration wins), and each listing takes a newer declaration from the vault. Each listing also reads the instance's vCPUs and memory and the boot and data volumes' sizes, with when (`stands`), and a build line's standing compares the declaration with what runs (`declared, not built: disk 50 → 180 GB`). Under `stratus --fake` the fake tenancy lists the volumes its builder made.

### Patch Changes

- 49d2d5f: A walk on the fake cloud can deploy ChRIS and add its accounts. The fake daemon's VMs answer the deploy's lines, and CUBE's API reads back what each was given.
- a41fd9b: The fake cloud answers what the walks need, and two render faults are fixed. The fake keeps when its price list was read, answers a cluster's volumes (none), and seeds a found cluster for adoption with `STRATUS_FAKE_FOUND=<name>`. VERIFY's stamp says its seconds, so a run again in the same minute shows it moved.
- 015cefb: A build's question names the free things its plan made before asking. `net build` makes its compartment and stack, and `vm build` its stacks, in order to plan; the question now says them ("already made to plan it, free: …; STOP leaves them, and a later build reuses them"), and a STOP says what it left rather than that nothing changed.
- 7ad165e: A new ChRIS account and a first ChRIS deploy ask first, and a machine build answered on its screen reads running. ADD says before the press when no ChRIS stands to add to; unsaved script edits are kept when the screen is left; a torn-down cluster's build count reads as history, and a teardown says what it has not counted instead of calling it standing.
- 77aae9e: A started billing step never reads as planned, and an answered question follows its task. A cluster stopped part way through its billing step reads PARTLY BUILT and billing; the machine's question says what STOP leaves billing; a line edited since its standing was read says so; the TD teardown blocks say which are counted and when; a lock line says what it writes.
- e3e58dd: A cluster build resumed after a kill asks before it builds on. Leaving a screen with a question standing keeps the question for its return, and a new user's line is saved before its account is made.
- Updated dependencies [a00da3e]
- Updated dependencies [6566de4]
- Updated dependencies [3636084]
- Updated dependencies [f6424bc]
- Updated dependencies [ecb4a20]
- Updated dependencies [2f4f3b3]
- Updated dependencies [7ad165e]
- Updated dependencies [38474eb]
- Updated dependencies [13842b6]
- Updated dependencies [4e2ce55]
- Updated dependencies [e20fe22]
- Updated dependencies [ecb4a20]
- Updated dependencies [2285cce]
  - @fnndsc/menu@0.37.0
  - @fnndsc/brasa@0.53.0
  - @fnndsc/calypso@0.29.3

## 0.12.1

### Patch Changes

- 7f6e01c: A ChRIS deployed with `--porter` now runs porter 0.9.11, with the ARGUS whose SIZE seat declares and builds.

## 0.12.0

### Minor Changes

- 352794c: A session reads Oracle's price list once and prices every VM from it, and a build line says what a build would change.

  `vm cost` used to fetch the whole price list (about 200 KB) two to four times for each answer; the session now reads it on the first price, says so in that answer, and keeps it (a failed read is not kept), and the `vm cost` model carries `pricesRead`. A build keeps the spec it made the tenancy match (`builtSpec` on the VM's record), so `play --status` says `declared, not built: disk 50 → 180` for a size declared since; a build that grows the data volume alone now counts as built. Under `stratus --fake` the fake tenancy answers what the fake builder applied, so `vm status` no longer marks a VM it built as gone.

### Patch Changes

- Updated dependencies [352794c]
  - @fnndsc/menu@0.36.0
  - @fnndsc/brasa@0.52.5
  - @fnndsc/calypso@0.29.2

## 0.11.1

### Patch Changes

- 012bbe7: A session signed in as the ChRIS admin, `chris`, no longer reports WARM-UP FAILED: FEEDS. CUBE makes `chris` with no home folder, so every `chris deploy` now gives it the home a sign-up gives any account (its groups, `/home/chris/uploads` and `/home/chris/feeds`, and the `public` and `shared` links), leaving any already there as they are.
- 0c57bc8: A ChRIS deployed with `--porter` now runs porter 0.9.10, with the chell, calypso and ARGUS it brings, instead of 0.9.2.
- 1a10768: A deploy no longer fails at its second step when the VM's bastion session is brand new. Every line sent to a VM is tried again (six tries, ten seconds apart) when ssh itself failed to carry it; a line the VM ran is never repeated.

## 0.11.0

### Minor Changes

- 289c9f8: A password on a ChRIS stratus deployed can be changed, with `chris passwd [<user>] [--on <vm>]`. The admin's (`chris`, the default) changes on the host, in `cube.env` on the VM and in CUBE together: CUBE sets `chris`'s password from `cube.env` at every start, so a change made in CUBE alone does not last. The operator is asked first, since CUBE starts again and is down for a minute or so; the new password is typed twice (empty: generated and shown once), checked by signing in, and kept in the tenancy. A run stopped part way finishes when asked again with the same password. Any other account's password is set in CUBE alone and never kept.
- 2c02bd2: Every session on every host now sees and manages the same VMs. The tenancy keeps each VM's SSH key and ChRIS passwords; a host's records are only a cache. A VM's secrets go into one vault per region in the tenancy (`mise`), written before its machine is built, after each `chris deploy`, and by the new `vm keep <name>` for a VM built before. `vm status` fills and corrects this host's cache from the tenancy, so a VM built from a terminal reads whole from a porter session, and one resized or torn down elsewhere is read again.
- 2c02bd2: A VM that stands can be resized: `vm new` with new sizes, then `vm build`. More vCPUs or memory change the machine in place, and the question before the apply says it reboots and what goes down with it; a grown boot disk or data volume has its filesystem grown afterwards over the bastion, so the space appears. A shrink, a new OS or a replaced volume is still refused unless `--allow-alter`.

### Patch Changes

- 274ef4c: Acting on a VM another session built takes its records over from the cloud, so it can be unlocked and torn down here.

  `vm protect` and `vm teardown` on a VM the tenancy runs that this session keeps no record of read its stacks back (its spec, its handles, its addresses) and keep it here, born protected, so the lock and the name typed back stay its guards. Plan, build, shell and `chris deploy` refuse it, since the session that built it keeps its SSH key. A VM made outside stratus is never taken over.

- 28a2e89: A VM's teardown is watched step by step, and `chris deploy` says on the machine itself what it put there.

  A VM teardown's two parts (the machine, then the data or its keeping) are steps on its record, each sent as the VM's row as it begins and ends, so a screen draws it going and gone. `chris deploy` tags the VM's instance with the CUBE API's address and porter's name, and a VM found in the tenancy reads them back, so a session that keeps no record of it still knows what runs on it.

- Updated dependencies [2c02bd2]
- Updated dependencies [28a2e89]
- Updated dependencies [274ef4c]
  - @fnndsc/menu@0.35.0
  - @fnndsc/brasa@0.52.4
  - @fnndsc/calypso@0.29.1

## 0.10.6

### Patch Changes

- 3e54496: The VMs and networks the tenancy runs are listed, not only those this session keeps.

  A session entered through porter keeps its own records, so the store VM built from another session read "no VMs" while it ran and served cube.chrisproject.org. The tenancy is now the truth: `vm status` lists every instance the tenancy runs outside a cluster (found in one Resource Search, then each holding compartment read for shape, size and addresses), named by stratus's tag or else the cloud's name, and a tagged VM whose data stands without a machine; `net status` lists the networks carrying stratus's tag. A VM this session keeps no record of reads as found (`vm <name>` shows it), and `vm new` refuses its name, since declaring it here would build a second machine beside it.

- Updated dependencies [3e54496]
  - @fnndsc/menu@0.34.3

## 0.10.5

### Patch Changes

- fe0d525: A teardown step an earlier pass did without keeping it lands on the record when the next pass passes over it.

  Harbor's record predated the steps: its destroy, read done from the empty stack, was passed over and never written, so the seat drew that block as still standing beside six gone. The pass over a step now writes it when nothing of it was kept, and keeps the earlier pass's time and words when it was.

## 0.10.4

### Patch Changes

- 4089a9b: A teardown is seven steps kept on the record as each ends, so it is watched step by step and resumes where it stopped.

  A teardown was one job with seven removals inside it, and the record learned only the final `gone`: a teardown that stopped part way (the daemon restarted under it) left a record that still read SERVING. Now each removal is a step (destroy, dns, image, volumes, stack, compartment, installer, in that order), begun and ended on the record with its time and what went, the state shown after each so a surface watching redraws; `cluster <name>` lists them. A cluster with steps done and no `gone` reads PARTLY TORN, bills nothing once the destroy is done, and refuses build, plan and verify; `cluster teardown` on it lists what an earlier pass finished and resumes at the first step not done, asking the name again.

- Updated dependencies [4089a9b]
  - @fnndsc/menu@0.34.2

## 0.10.3

### Patch Changes

- bf7b94d: A teardown is seen running: its condition, its task to follow, and the Resource Manager log streaming as it goes.

  The operator tore harbor down and saw nothing for the quarter hour the destroy took. Three causes. The Resource Manager log was read paged, and that read answers `invalid pagination token` a few thousand lines in, on every ten-second poll, so no line of the destroy was ever passed on (the read was forgiven, not shown); the log is now read as one text. The cluster's state only ever looked for the build's task, so a teardown was never `running` and the condition never moved; the state now carries the teardown's task (`/proc/steps/<name>-teardown`, step `teardown`) and the condition TEARING DOWN, and `cluster teardown` shows the state as the task starts and as it ends (GONE), so a surface watching redraws without asking.

- Updated dependencies [bf7b94d]
  - @fnndsc/menu@0.34.1

## 0.10.2

### Patch Changes

- 4287745: Tearing down a cluster torn down before, but still tagged in the tenancy, removes what is left.

  An earlier teardown could leave a cluster's empty stack, its image bucket and its compartment behind (quay, 2026-10-25), so the tenancy search kept finding it as GONE and the dashboard kept listing it. The record is rewritten to what the tenancy still holds, the line asks for the name typed back, and the leftovers go; with nothing of it left in the tenancy the answer says so.

## 0.10.1

### Patch Changes

- 5ebb2b5: A cluster torn down with nothing of it left in the tenancy leaves every listing; `cluster status` names it in a last line.

  Its record stays on disk. The mode (READ, MANAGE) is no longer carried as a refusal in `cluster status`: what the cluster is refuses a verb; the session's mode is the surface's to draw, which asks the password in READ (docs/stratus.adoc, D14, D15).

## 0.10.0

### Minor Changes

- 1e3f235: A session's refusal in READ says what the operator chose and how MANAGE is had, never the tier's name; the halted condition is PLANNED or PARTLY BUILT, never STOPPED; `vm status` carries a model.

  `net build`, `vm build`, `chris deploy`, `chris user add`, every teardown and the plans say `entered as READ, so nothing outside this host changes; MANAGE asks your password once`; `cluster status` carries that hold on BUILD, ADOPT and TEAR DOWN for the controller. A cluster whose build halted reads PLANNED before anything bills and PARTLY BUILT after, since nothing ran that could stop. `vm status` answers `stratus.vm.status` beneath its text, a row per VM with its state, addresses, lock and the ChRIS on it (docs/stratus.adoc, D14, D16, D17).

### Patch Changes

- Updated dependencies [fa14453]
- Updated dependencies [fa14453]
  - @fnndsc/calypso@0.29.0
  - @fnndsc/menu@0.34.0
  - @fnndsc/brasa@0.52.2

## 0.9.0

### Minor Changes

- e887cbf: A cluster script replays: `cluster new` on a kept cluster compares, and `play --status` reads the cluster lines.

  `cluster new <name>` on a cluster already kept reads unchanged, or rewrites the spec and says what changed (the kept spec as its base; the zone and the compartment are the cluster's for life and another is refused). `play --status` reads `cluster new`, `plan`, `build` and `verify` from the record: not yet, ready, done or changed, and the build or plan task running now (docs/stratus.adoc, D17; infra's `chrisproject/harbor.mise`).

## 0.8.1

### Patch Changes

- 7eaf6d6: A script's status names the task running a line now, so a surface can follow a build instead of holding it.

  `play --status` reads it for a `net build`, `vm build` or `chris deploy` whose job runs under `/proc/steps/`, and for a `chris user add` whose add job names its user (docs/stratus.adoc, D17).

- Updated dependencies [7eaf6d6]
- Updated dependencies [7eaf6d6]
- Updated dependencies [7eaf6d6]
  - @fnndsc/brasa@0.52.1
  - @fnndsc/calypso@0.28.5
  - @fnndsc/menu@0.33.1

## 0.8.0

### Minor Changes

- 05ed375: A script's `net`, `vm` and `chris` lines say where they stand to `play --status`, from the kept records alone.

  `net new` and `vm new` read done when the line matches what is declared and changed with the difference; `net build` and `vm build` read not yet until what they stand on is declared and built, done once built, and changed when the spec was declared again since (every record now carries `declared`); `chris deploy` reads not yet until the VM is built, changed when the profile, compute, host or porter differ from what was deployed or the VM moved under it, ready while a host waits on DNS, done once deployed; `chris user add` reads not yet without a ChRIS and ready otherwise (CUBE is asked only when it runs). `vm cost` and `chris status` read as a dash: they keep nothing.

- 6f3df8a: Scripts live in a library mounted at `/scripts`: git repositories named by `scripts add`, cloned on this host.

  `scripts add <name> <repo> [--folder <folder>]` names a repository of scripts (the whole of it, or one folder) and clones it under stratus's state; `scripts` lists the sources with each clone's head; `scripts pull [<name>]` brings a clone up to date, fast-forward only, cloning again one that is gone; `scripts remove <name>` forgets a source and removes its clone. Each source is read at `/scripts/<name>/`, read-only and without its `.git`, so `ls`, `cat`, `play /scripts/<name>/<file>.mise` and `play --status` name one path the script screen (D17) reads too; `/scripts/mine/` is this host's own folder, written to, where a step's edits land as working copies. The sources are kept in `scripts.json` beside the session's configuration.

- 7943b0e: What a VM would cost is a question of its own: `vm cost`, in `vm new`'s words, declaring nothing.

  `vm cost <name>` with `vm new`'s options says what that VM bills at list price, an hour and a month, and what its data alone keeps billing after a teardown. On a declared VM the options given change its spec for the answer and the difference is said (`vm cost store --memory 16`: `$0.052 → $0.068 an hour, … (+$11.68 a month)`); on a name not declared they are the whole spec, and `--net` is not needed, the price being the session's region's. Bare, `vm cost` prices every declared VM. Nothing is declared or saved.

- dde6635: What the cloud sells a VM is one question, `vm limits`, answered in the spec's own words.

  `vm limits` reads the shape VMs are built from in the session's region and says, in `vm new`'s words, what it allows: vCPUs from the least to the most in the cloud's steps (OCI sells E5.Flex by the OCPU, two vCPUs at a time), memory in GiB and per vCPU where the cloud bounds it, the disks' floors and ceilings. A slider in the script screen (D17) takes its ends and steps from this answer and never from a page; the per-vCPU memory range comes to `CloudShape` as `memoryPerVcpuGib`.

- ecc91e9: A VM's cost and the shape's limits travel as models under their text, so a surface prices a step as its levers move.

  `vm cost` answers `stratus.vm.cost`: a row per VM priced with its spec, its rate (the machine and the data apart), whether it is declared, what the line changed and the declared rate before the change. `vm limits` answers `stratus.vm.limits`: the shape's ends and steps in the spec's words (docs/stratus.adoc, D17).

### Patch Changes

- Updated dependencies [05ed375]
- Updated dependencies [ecc91e9]
- Updated dependencies [ecc91e9]
  - @fnndsc/brasa@0.52.0
  - @fnndsc/menu@0.33.0
  - @fnndsc/calypso@0.28.4

## 0.7.0

### Minor Changes

- da946ab: ChRIS goes on a built VM with `chris deploy <vm> --profile minimal`. Over the network's bastion, as a task, it writes CUBE 6.11.0's production compose (CUBE under uvicorn, its workers and scheduler, Postgres, Dragonfly, NATS, pfcon 5.3.1 in-network running plugins through the VM's Docker, Caddy in front) to the data volume, starts it, waits for CUBE, registers the compute resource (`--compute`, default the VM's name) and checks `chris` sees the admin API. The internal secrets are generated once and kept on this host; the admin password is asked once (empty: generated and shown once) or read from `--admin-password-file`. A VM below the profile's floor is refused and told by how much. With `--host`, it waits for public DNS to give the name the VM's address and for the certificate, and a replay resumes there. `chris status` says what is deployed where.
- 1f4503f: A deployed ChRIS gets its own door to mise, porter, under a name of its own: `chris deploy --porter <name>`.

  porter (with the chell, calypso and ARGUS it brings) runs as one more service in the VM's compose project, its image built on the VM from Node and the pinned npm release (porter 0.9.2), its session folders in a volume on the data volume. Caddy serves porter's name with its own certificate, and answers to CUBE's name inside the network, so porter's sessions log in to CUBE by its public name without leaving the VM. The registrar is asked for porter's name as for the host's, and the deploy waits for its DNS and its door (`/login`) over HTTPS; a replay resumes. `--porter` needs `--host` and a name of its own. porter's cookie secret is made by the first deploy with a porter and kept beside the others.

- ab459ee: A ChRIS stratus deployed gets its users from `chris user add <name> --email <address>`, on the VM.

  Every deploy turns CUBE's own sign-up off (`DISABLE_USER_ACCOUNT_CREATION`), so CUBE's API makes no account, the admin's included. `chris user add` makes it on the VM instead, over the bastion path, in the CUBE container, with CUBE's own user model, so the account gets its groups and home folders as a sign-up gives them. It acts on the ChRIS `--on <vm>` names, or the only one this stratus deployed; more than one and no `--on` is refused with their names. `--email` is needed. The password is asked (empty: generated and shown once) or read from `--password-file`, given on stdin, and never kept on this host. A name already there with the same email is left as it is, so a script replays; with another email, or an email another account has, it is refused.

- f6790b6: The OpenShift cluster's verbs are `cluster` now, freeing `domain` for the Trusted Domain recipe. They are `cluster new`, `plan`, `build`, `status`, `verify`, `adopt`, `teardown`, `protect`, `size` and `attach` (docs/stratus.adoc, D16). The tenancy's folder is `clusters/`, the tag that finds a cluster in the tenancy is `mise-cluster=<name>`, the expect subject is `cluster`, the launcher's checkout flag is `--cluster NAME=CHECKOUT`, and the state event is `stratus.cluster.state`. A daemon starting where the old `stratus/domains/` folder stands and `stratus/clusters/` does not moves it once. The Kubernetes driver's folder is `src/kube/`. Clusters built before this carry `mise-domain`; retag their stacks and compartments to `mise-cluster` so the session finds them.
- 68e0136: Networks for VMs are declared, built and torn down with `net`. `net new <name> --cidr <range>` declares a network and builds nothing; on one already declared it prints `unchanged` or the change. `net build` plans as a task, says the counts and asks, then applies; a plan that touches what exists is refused unless `--allow-alter`. On OCI a network is a compartment of its name (an empty one is adopted), a VCN, an internet gateway, the default route and security list (SSH only from inside), one public subnet and an OCI Bastion admitting only this host's public address, all from a Terraform module stratus keeps, run in Resource Manager and tagged `mise-net=<name>`. `net teardown` refuses while anything stands in the compartment, then asks for the name typed back.
- 8183f6c: A ChRIS's name is pointed at its VM at GoDaddy by `chris deploy --host`, asked first. When public DNS does not yet give the name the VM's address and the zone's name servers are GoDaddy's, it reads the name's records through GoDaddy's v3 API with the token kept in `~/.config/stratus/godaddy`, says what it would change (`remove CNAME cube → …, add A cube → <address> (TTL 600)`) and asks; on yes it makes the change, then waits for public DNS and the certificate as before. Without the token, or for a zone kept elsewhere, it says where to point the name by hand.
- b227791: VMs are declared, built, reached and torn down with `vm`. `vm new <name> --net <network> --vcpu --memory --disk --data --os [--open 80,443] [--data-backup daily]` declares a VM in portable words and builds nothing; on one already declared it prints `unchanged` or the change. `vm build` plans its two stacks as tasks (its data: the volume, daily backups and a reserved address; its machine: the instance, boot disk, a security group and the volume's attachment), says the counts and the cost an hour and a month and asks, applies both and points the address at the machine. On OCI the machine is an E5.Flex from the newest image of the OS, pinned at the first build; cloud-init puts Docker's data on the volume at `/srv/data`. `vm shell` opens a session on the network's OCI Bastion for the VM's own key and prints the SSH line. A VM is born protected (`vm protect <name> off`); `vm teardown` removes the machine and keeps the data and address, `--all` takes those too on the name typed back.

### Patch Changes

- Updated dependencies [f6790b6]
  - @fnndsc/menu@0.32.0
  - @fnndsc/brasa@0.51.2
  - @fnndsc/calypso@0.28.3

## 0.6.1

### Patch Changes

- Updated dependencies [8fd7226]
- Updated dependencies [ec2d610]
- Updated dependencies [68d09fc]
- Updated dependencies [71f3c63]
  - @fnndsc/brasa@0.51.0
  - @fnndsc/calypso@0.28.2

## 0.6.0

### Minor Changes

- 9a58e99: A Trusted Domain found in the tenancy is shown as the cloud says it, before anyone adopts it; an adopted one can be torn down; a teardown removes what carried the domain's tag.

  Found domains (docs/stratus.adoc, D15) used to read FOUND · NOT ADOPTED with no address, no spec, no steps and STOPPED, whatever their state, until `domain adopt`: through porter every user but the builder saw every domain that way. Now `domain status` reads each found domain from the cloud: its address and spec from its stack's variables, its condition from what lives in its compartment and what the stack still holds (UP, STOPPED, or GONE when nothing is left but its tag), its steps as far as the cloud attests them. Adoption stays what `plan`, `verify`, `build` and `teardown` wait on.

  A found domain with nothing left of it but its tag takes `domain teardown <name>` without an adoption: nothing a lock would keep. An adopted domain is torn down as a built one is, once `domain protect <name> off` has been said and the name is typed back; it used to be refused by name.

  A teardown now also removes the stack itself (it carried the tag, so the domain was found again), any block volume left in the domain's own compartment with the attribution tag, and the compartment with the image bucket in it when stratus made them (`domains/<name>`); a compartment that is not stratus's keeps itself and loses the tag. A domain with no zone known has no records looked for.

## 0.5.1

### Patch Changes

- 90c17b3: Reading capacity or spend no longer holds the session, so a console attaching mid-read gets its prompt at once. The limits `capacity` reads are kept for ten minutes and read four at a time, so a repaint or the CAPACITY pane answers from what was read.

## 0.5.0

### Minor Changes

- 4568c64: A stratus session lists every domain its tenancy holds, found by the `mise-domain` tag, not only its folder's (#1286). One the host keeps nothing of reads FOUND · NOT ADOPTED and answers reads only; `domain adopt <name>` with no checkout keeps it here from what its stack says, and the build verbs refuse it by name until then. The driver gains `domains_find`; the builder `stack_describe`.

### Patch Changes

- 6323634: Reading capacity with no family named lists every family the region offers, instead of refusing (#1284). Before, a session whose domains' specs named no family was told to name one.
- Updated dependencies [f086bc6]
- Updated dependencies [4568c64]
  - @fnndsc/calypso@0.28.1
  - @fnndsc/menu@0.31.1

## 0.4.3

### Patch Changes

- Updated dependencies [41769da]
- Updated dependencies [0efbb7c]
- Updated dependencies [7a10507]
- Updated dependencies [b8bc519]
- Updated dependencies [56debd5]
  - @fnndsc/brasa@0.50.0
  - @fnndsc/calypso@0.28.0
  - @fnndsc/menu@0.31.0

## 0.4.2

### Patch Changes

- a5a0d6d: A domain teardown now finishes, and runs again where it stopped (#1270). The first real teardown (quay) removed everything that bills, then failed: Red Hat would not delete the installer's infra-env while its 3 hosts were registered to it. The installer's hosts are now deregistered first, then the infra-env, then the cluster.

  A teardown that stopped part way can be run again. When the stack holds nothing (an earlier pass destroyed it, and the cluster with it), it runs no destroy job and does not ask the gone cluster for its volumes, which used to refuse the run; the preview says so. The DNS records, the image and the installer's records are removed again, and each is no error when it is already gone.

## 0.4.1

### Patch Changes

- Updated dependencies [e9ea847]
- Updated dependencies [e12598c]
- Updated dependencies [f8b07e0]
- Updated dependencies [26df4e2]
  - @fnndsc/brasa@0.49.0
  - @fnndsc/calypso@0.27.1

## 0.4.0

### Minor Changes

- f27596d: A domain's build now puts ChRIS on its cluster and checks it end to end, once the cluster has settled.

  The steps after the install are no longer placeholders. `verify` runs the ten checks and asks again each minute, for up to 30, while a new cluster's operators settle. `chris-deploy` installs the fnndsc/chris chart with `helm`, pinned to one node. `chris-seed` makes the test user and the smoke plugins through chrisomatic. `smoke` runs miniChRIS-OKD's journey against the public Route. BUILD and `tenant.mise` now build all the way through `smoke`, and the Kubernetes client waits out the 429 a settling API answers.

- fd1711f: A domain whose build stopped part way reads STOPPED, not SIZING · NOTHING BUILT.

  The new condition covers steps done with none running and the domain not up. The line under it reads PLANNED · NOTHING BILLED when the next step is the first that bills, as after NO at the billing question, and NOT FINISHED otherwise.

- 02c20bf: Every function name now says what it does: the 462 that put a preposition where the verb goes are renamed (#1227).

  The style guide names a function `<subject>[Qualifier]_<verb>[Adverb]`. Names such as `answerRows_of`, `seriesUID_ofPath`, `options_toParams` and `ask_onPane` put a preposition in the verb's place, which names the result without saying whether the function derives, parses, builds or renders it. They are now `answerRows_derive`, `seriesUID_parse`, `options_convertToParams` and `askOnPane_await`. A preposition may still qualify the verb (`x_readFromCache`) or the object (`askOnPane_await`); it may not start the method.

  `npm run lint:rpn` (`scripts/rpn-prepositions.mjs`) refuses a function, `const` function or underscored method whose method is, or starts with, `of`, `to`, `with`, `from`, `for`, `by`, `as`, `in`, `on` or `at`, and CI runs it. The exported names change with no aliases kept: nothing outside this repository imports them.

- 55e2041: A new domain finds its DNS zone in the tenancy: the only one by default, else one chosen on SIZE or named.

  `domain new` and `domain size` read the tenancy's DNS zones; a named `--base-domain` must be one of them, and with several and none named `domain new` refuses, listing them. The size model carries `dnsZones`. In ARGUS, SIZE shows a ZONE choice and COMMIT stays dark until a zone is set.

### Patch Changes

- a61f844: The `compartment` step waits out a just-made `domains` compartment that OCI does not yet find, instead of failing.

  Found live building quay: the parent read ACTIVE while creating a compartment inside it answered not found. The step now retries a not-found, making the compartment inside it or reading a new one's state, for up to ten minutes, logging that it waits; the `iso` step does the same for an image copied into a bucket just made.

- 68d496d: Pressing the DOMAINS tile now opens the TD controller, and an adopted domain shows the ChRIS steps it already did.

  Before, the tile opened the files listing, so the controller could only be reached by typing `domain`. An adopted domain read as unfinished because adoption carried only the machine's steps. Adopting a domain again catches it up from its checkout.

- 4bc9d87: The dashboard and every other line keep working while a long build is being followed.

  Following a task (`domain build`, `wait`) steps out of the session's turn between the task's lines, as a question already did, so a pane's reads run meanwhile; STOP still reaches the follow. A line whose browser has closed can now be stopped from any surface. A line typed in one browser never opens on another.

- 5731276: A built domain's last check now reads as a short verdict, such as "pass · 7 steps · 17 s", instead of raw output.
- Updated dependencies [fd1711f]
- Updated dependencies [4bc9d87]
- Updated dependencies [5602a4f]
- Updated dependencies [c58c3a6]
- Updated dependencies [02c20bf]
- Updated dependencies [55e2041]
  - @fnndsc/menu@0.30.0
  - @fnndsc/brasa@0.48.0
  - @fnndsc/calypso@0.27.0
  - @fnndsc/fond@0.6.0

## 0.3.0

### Minor Changes

- b4cd618: Every session can play a manifest and make claims again: each backend registers what can be claimed about its world. `expect` keeps its grammar, `--within` and `path exists|count` in the core; ChRIS registers `gather`, `feed`, `run` and `path … tags`, and stratus registers `domain` (`step <name>`, `verify`, `class`, `cost`), so a tenant's manifest can assert its domain. `play` reads a manifest through the backend's files, then the engine's disk. A play no longer stops at its first line when an earlier command in the session had failed: each line is judged on its own status (#1056, stratus.adoc D14).
- 9b328dc: A domain gets its own compartment and is born protected. The build's first step, `compartment`, makes `domains/<name>` (and `domains` once) tagged `mise-domain=<name>`, so a second tenant needs nothing made by hand; the shared zone and the `openshift-tags` namespace are found wherever the tenancy keeps them. `domain teardown` refuses a protected domain until `domain protect <name> off`, a line of its own. `domain build` asks for Red Hat's service account when it will need one and none is kept, and keeps it on the host, mode 600 (stratus.adoc D14).
- 05ec948: A domain now says everything the TD controller draws: where it stands in one word, what it costs, what is refused on it. `domain status` answers each domain with its condition (SIZING, ASKING, BUILDING, UP, SERVING, FAILED, GONE), whether it bills, whether it was built here, adopted or read from a checkout, what is refused on it and why, its spec, each step with its times, the build's running task, the last plan counted with drift apart, and the last verify check by check. `domain build` shows its domain as a `stratus.domain.state` event at its start, on each line it logs, and before each question. `domain size [--family F]` reads what a new domain is sized against: each zone's free cores and memory, the family's shape and price, and the starting spec. `domain verify` keeps its checks beside the plan, and `domain <name>` reads that one domain.
- dd0b518: A tenant is a manifest: `~/tenant.mise` builds a domain from its written spec through the install and verifies it.

  stratus ships `tenant.mise` and shows it in the session's home beside the domains; `play ~/tenant.mise --param NAME=quay` runs `domain build --through run`, `domain verify` and their claims, answering the domain's status. The session's files can now be read by `play` and a surface. In ARGUS, the TD controller's COMMIT writes the spec and then plays the tenant on BUILD.

### Patch Changes

- a1a7fc5: An adopted domain counts its compartment step as done. It came with a compartment of its own, and one adopted before the step existed reads the same.
- Updated dependencies [e1d052d]
- Updated dependencies [b4cd618]
- Updated dependencies [6a766d2]
- Updated dependencies [52b9691]
- Updated dependencies [9c9ec38]
- Updated dependencies [05ec948]
- Updated dependencies [d6cdb13]
- Updated dependencies [caff86a]
- Updated dependencies [46bc80d]
  - @fnndsc/brasa@0.47.0
  - @fnndsc/menu@0.29.0
  - @fnndsc/calypso@0.26.2

## 0.2.1

### Patch Changes

- Updated dependencies [f2180c1]
- Updated dependencies [c90b8a2]
- Updated dependencies [243aafa]
- Updated dependencies [0a52833]
  - @fnndsc/brasa@0.46.0
  - @fnndsc/calypso@0.26.1

## 0.2.0

### Minor Changes

- cd9c77e: A domain harbor-oci built can now be adopted and planned against from the session. `domain adopt <name> --from <checkout>` keeps its ids, spec, step evidence and secrets (mode 600, never served) with the domain's own state; with the `tasks` tier it also makes an OCI Resource Manager stack of Oracle's pinned `create-cluster-v1.6.1.zip`, tagged with the domain's name, and imports the Terraform state the checkout kept. `domain plan` with the tier then runs a plan job against that stack and reads the plan back as JSON, counting `Oracle-Tags` drift apart from real change. An adopted domain is never built on, and a domain kept here stands in for its checkout in the tree. Every Resource Manager job's log follows into the step's, and a stop cancels the job without forcing it.

  A plan's line counts a resource destroyed and made again as replaced, naming the kinds, so a re-plan of the live domain reads "0 to create, 21 to replace (loadbalancers), 0 to change and 24 Oracle-Tags drift, 0 to destroy". Adopting again finds the stack already tagged with the domain's name and takes it, rather than making a second. A Resource Manager log that cannot be read while the job writes it no longer fails the step: it is read again on the next poll.

- 4a2a561: A Trusted Domain can now be built on OCI from the session, and torn down. The build runs through Resource Manager and Red Hat's Assisted Installer, as harbor-oci proved it. `domain new --compartment` names where it goes. Preflight reads the credential, the compartment, the attribution tag, the room in each availability domain, the load balancers free, the zone's delegation and the SSH key, and refuses a spec with workers, since only the compact cluster is proven. The discovery image is copied into a private bucket and linked for a week; the link is kept as a secret. A new stack's variables come from the spec, the apply's outputs give the load balancers and the platform manifest, and the three A records are written in the zone. The installer takes a service account's token without a scope, fetches the pull secret each time, waits for every host to be known, and starts the install when the cluster is ready; the kubeconfig and the administrator's password are kept on the host. `domain teardown <name>` reads the cluster's own volumes, shows what goes, asks for the domain's name, then destroys the stack's resources and removes the records, the image and its link, those volumes and the installer's records; it refuses an adopted domain or one read from a checkout. New launch flags: --redhat-account and --ssh-key.
- 49ccdfd: The stratus prompt says where in the substrate a session stands: cloud, tenancy, region, user, domain, directory.

  The domain segment appears when the working directory is inside one.

  Sent as the wire's backend-neutral segments (docs/stratus.adoc, D9). Disconnected, the leader reads `OCI ✗` as an alert. The user is the identity as the cloud writes it, never shortened by the daemon; a surface short of room truncates it from the left.

- 14f8fc1: What each domain costs can now be read from the session: spend prices its machines, volumes and load balancers. Machines are priced by vCPU and memory while they run, volumes by size and performance, load balancers by the hour and their minimum bandwidth, as harbor-oci's burn did. Each line gives the rate an hour and what it has come to since the resource was made, then the domain's total; it is an estimate, not the bill. `domain status` carries the same cost in a line and in its model. The OCI driver now reads an instance's OCPUs and memory, a volume's performance units and a load balancer's minimum bandwidth, and the storage and balancer parts of Oracle's price list.
- 2a5a921: A Trusted Domain can now be made, priced and built from the session, over the fake cloud for now. `domain new <name>` writes a spec in `harbor-oci`'s shape and nothing else, kept with the domain's state under `$XDG_STATE_HOME/stratus/domains/<name>/`. `domain plan` reads only: the fit per availability domain, the hourly cost of compute and memory, where the steps stand; the infrastructure plan itself needs the `tasks` tier. `domain build` runs the steps (preflight to run) as a task, `/proc/steps/<name>-build`, written once over the cloud's build half and the installer; it stops before the first step that bills and asks, with the plan's counts and the cost, and refuses a plan that alters what exists. The build outlives every surface and a daemon restart, which picks it up from its first step not done. A built domain shows under `~` and in `domain status` beside those read from checkouts. A real cloud's build half comes with step 4b; `stratus --fake` builds over a fake cloud and installer on a clock.
- 5c90e5a: A domain built by harbor-oci shows under the session home; `domain status` says where each build step stands.

  `stratus --domain harbor=~/src/harbor-oci` puts `domains/harbor/` under the tenancy: `spec.yaml`, `settings` (no credentials), `state.json` (the ISO link's URL withheld), `steps/<nn-name>/` with each step's `state` and the `evidence` it rests on (`unknown` where the host keeps none), and `auth/`, whose files are refused with their host path. `domain status [<name>]` prints the same with the compartment's live resource counts; a verb that would start a host program is refused by name.

- 93fb6a4: A tenancy's instances, networks, load balancers, volumes, buckets and DNS zones list under each compartment.

  Every container level holds a kind folder per resource kind for the session's region, counted by one Resource Search. A resource is a folder of field files (`name id state region created tags info.json`, plus an instance's `shape zone ips`, a volume's `size attached`, a load balancer's `ip shape`); a network nests `subnets/` and `securitygroups/`; a bucket shows `links` and its `objects/` as files (small ones readable); a DNS zone shows `records/`, a file per name. `ls -l` marks each kind and shows its lifecycle state, coloured. Duplicate names wear `~<id6>`, answers are cached a minute.

- dcdc6cd: A stratus dashboard shows DOMAINS (each domain's last build step) and CAPACITY (what each zone has free).

  DOMAINS reads `domain status` and CAPACITY reads the new `capacity` command, through the wire's new `stratus.domains` and `stratus.capacity` models (menu). `capacity [<family>…]` lists, for the shape families named or those the domains' specs name, each limit their shapes draw on per zone, permitted and free; a shape now names its limit service. A domain with a step gone wrong shows in red.

- 0778c63: A domain's cluster can now be verified from the session, by harbor-oci's ten checks, without `oc` or `dig`. Its ten checks are the API's `/readyz`, the cluster version, nodes Ready, the OCI cloud controller (providerIDs, shapes, zones), operators settled, the default storage class, the three DNS records from a public resolver, the console over the router's CA, CPU headroom for a plugin job, and a block-volume probe. Nine only read; the probe makes a 50 GiB claim and a pod and deletes them, so it runs only under the `tasks` tier and otherwise says so. The kubeconfig is read on the host and never leaves it. The result is kept as the domain's verify step, so `domain status` and the DOMAINS tile show it. Adoption now keeps the load balancers' addresses from the state's outputs. A `--fake` daemon verifies against a fake healthy cluster.

### Patch Changes

- 49501d4: stratus now takes --host-control tasks with a space as well as with an equals sign, and its usage names the tasks tier.
- 1037628: A domain's verify, plan and build are refused as verbs not yet written, no longer as host programs. The build steps become the driver's own code, with Terraform run through OCI Resource Manager; harbor-oci is the specification they are ported from, never a program stratus runs (docs/stratus.adoc, D3).
- Updated dependencies [0388f12]
- Updated dependencies [01fcb59]
- Updated dependencies [49ccdfd]
- Updated dependencies [49501d4]
- Updated dependencies [49501d4]
- Updated dependencies [49501d4]
- Updated dependencies [14f8fc1]
- Updated dependencies [2a5a921]
- Updated dependencies [dcdc6cd]
  - @fnndsc/calypso@0.26.0
  - @fnndsc/brasa@0.45.0
  - @fnndsc/fond@0.5.1
  - @fnndsc/menu@0.28.0

## 0.1.0

### Minor Changes

- 1e637f1: stratus: a session over the cloud substrate a Trusted Domain runs on, reading a tenancy.

  The first slice of docs/stratus.adoc: one backend, clouds as drivers. The package holds the driver interface, a fake cloud that runs the driver contract, and the OCI driver over Oracle's SDK (identity, compartments, regions, availability domains, limits, shapes, list prices). A session mounts its tenancy under /net/oci/<tenancy>/: compartments nest as the cloud nests them, a duplicate name wears ~<id6> and the plain name refuses, regions/ holds each region's zones, limits, shapes and prices as folders of field files, domains/ is the home. Every answer is kept for a minute. The stratus command hosts the session as a calypso daemon on the bastion; --fake hosts the fake cloud. CI boots it with no ChRIS package loaded and a ratchet keeps oci-\* imports inside the OCI driver.

### Patch Changes

- Updated dependencies [1e637f1]
  - @fnndsc/fond@0.5.0
  - @fnndsc/brasa@0.44.1
