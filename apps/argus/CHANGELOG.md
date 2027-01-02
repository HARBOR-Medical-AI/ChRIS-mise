# @fnndsc/argus

## 0.64.0

### Minor Changes

- c07dc35: A feed with a cancelled job no longer reads as finished successfully, and says how many were cancelled and why. ChRIS cancels a job itself when it cannot start it, and a feed that lost some that way read `finishedSuccessfully`. It now reads `cancelled` in `proc feeds`, `feed tree`, `expect`, the runs list and the prompt's notes. `proc stat` and `feed tree` give the count and ChRIS's reason, a waited run names it, and in ARGUS the bar over an open feed and the facts of the job do the same.
- c5d9ad9: An imaging study opens on a screen of its own, with every series in view and the tools beside the images. Show one, two or four series at once, or COMPARE two of a patient's studies, the older on the left, scrolling together. Measure lengths, angles, ovals, areas and Cobb angles, and mark with arrows; SAVE keeps them with your files and they return with the series. READ in IMAGING STUDIES opens it, and so does `study <folder>`. Two faults of the image pane are mended: a file holding many images no longer loses its last one, and a length on an image with no scale is no longer saved as millimetres. Whatever it waits for shows a moving bar: a study, the one beside it, a series, the pictures of the series, a save.
- 94991ae: Find series by what they are called, across every study in ChRIS, and gather a cohort from the list. IMAGING STUDIES has a SERIES list beside STUDIES: type a word such as `mprage`, press GATHER on the series you want, and READ to see one in its study. On the console, `pacs series mprage` lists them, and `gather add @SER2,5` or `pacs series mprage | grep -i sag | gather add` picks from the list. The files of one series are now listed by `pacs images <folder>`.
- ecc69a2: The dashboard has an IMAGING STUDIES tile: every scan already in ChRIS, the latest first, one press from being read. The tile opens a list of all of them without a PACS query; type a patient, date, modality or description to narrow it, and press READ on a row. An account that may not read imaging is told so. A study opens on its first series with images, past any report or markings filed ahead of it, and one that holds only those says so.

### Patch Changes

- Updated dependencies [c07dc35]
- Updated dependencies [48e99b5]
- Updated dependencies [94991ae]
- Updated dependencies [491e345]
- Updated dependencies [974946f]
  - @fnndsc/menu@0.48.0

## 0.63.0

### Minor Changes

- e6e4acb: Try PHAROS, redrawn: panes are plain outlines, and their controls fold out from two corners. Press the top left corner of a pane for its own controls and the bottom right for what it shows; the top edge measures where you are. Pick how the folds move in the header, and your choice follows you to any browser.
- b670db3: A script that needs settings can be run from its screen: fill them in and press RUN THE SCRIPT. The new accounts' passwords are set there too. Each line is shown and sent with the values in it. A line run alone always asks before it changes anything. Long names in the header are shown whole.

  The script screens say each state in plain words: NOT STARTED, 2 OF 6 DONE, CAN RUN NOW, NEEDS AN EARLIER STEP.

  In PHAROS the log of a script, VM or Trusted Domain screen is its own pane, folded in and out from its top left corner.

  A step that is running pulses on the rail, as everything busy does. The check, arrow and play marks are gone.

- 6522490: People can sign in to a ChRIS on a cluster at an address of your own, with a certificate browsers trust.

  `chris deploy <name> --on <cluster> --porter-host <address>` sets it and the ChRIS keeps it. ARGUS has SIGN-IN ADDRESS on a new Trusted Domain, on CHRIS before its first deploy, and on CHRIS once it is up, with the DNS record to add.

  A deploy on a cluster adds that record itself when the domain is at GoDaddy and this host holds its key (`~/.config/stratus/godaddy`). It asks first, or takes `--yes` in a script.

  A deploy on a cluster says what it is doing: its jobs are listed on CHRIS, with the one that is running and what it waits for, such as Let's Encrypt checking the addresses.

- 6522490: ARGUS is silent until you turn sound on with AUDIO in the header's menu. A browser where you already turned it on stays on.

### Patch Changes

- 4fea673: See a graph draw itself again when the browser drops its 3D, instead of a white pane. If the browser refuses, the pane says so and offers a button. Closing a zoomed pane now brings the rest of the page back, and the PACS form keeps its QUERY button in view in a narrower window.
- aa820d5: A VM or a script pressed on the dashboard in a narrow window answers in the console, where the press used to do nothing.
- 19e5255: A long question, such as what a cluster build makes and costs, is now shown whole instead of only its last words. In a cloud session PHAROS now has the same orange as LCARS, and the Trusted Domain, VM and script screens are drawn in its shapes. A long list of Trusted Domains or VMs scrolls in its place, so the header no longer grows and pushes the build's map out of view.
- 1434d92: The script screen no longer shows a script's name and parameters as steps to run, and saving a script keeps them. A script whose state could not be read says NOT READ instead of DONE. In a cloud session, a `chris` line typed in the console now runs.
- Updated dependencies [b670db3]
- Updated dependencies [6522490]
  - @fnndsc/menu@0.47.0

## 0.62.2

### Patch Changes

- 3ba1be7: Read why a session has no terminal. The console told everyone to install python, make and g++, even where the terminal was turned off on purpose. It now says which it is, and what still works.
- Updated dependencies [3ba1be7]
  - @fnndsc/menu@0.46.1

## 0.62.1

### Patch Changes

- 7de79cb: See ADD BERTHS as the next step on a cluster's screen when its ChRIS is up without berths. The screen said DONE and offered only OPEN CHRIS, so the button was easy to miss. A deploy over a running ChRIS now says it updates the web interface.
- e44fdc5: See berths start while a deploy adds them to a cluster. The deploy screen listed the parts of the deploy before it, all UP, until the last minute, and berths were in no list. Parts are now read as a deploy begins, with Berths among them.

## 0.62.0

### Minor Changes

- 62c4be4: Get a terminal and a private folder of your own when you sign in to a ChRIS on a cluster. Each person's session runs in its own pod, which reaches CUBE and the internet but no other person's, and files are kept in the cluster's shared file store. A ChRIS deployed earlier is offered ADD BERTHS, and `chris deploy --berths off` goes without them.
- d07f5bf: Put a PACS beside ChRIS on an OpenShift cluster: Orthanc, PFDCM and oxidicom. Choose COMPLETE for PROFILE on the TD controller's CHRIS, or type `chris deploy --profile complete`. Orthanc asks for a login, and is reached from inside the cluster only; the deploy's smoke test sends one made-up image from Orthanc to CUBE. A cluster's ChRIS now goes up with the chart fnndsc/chris 1.3.0, which runs pfcon 7.0.0.
- 96952eb: Sign in to a ChRIS on a cluster from a browser: every deploy there now installs the web interface beside CUBE. OPEN CHRIS leads to it, the deploy's smoke test signs in through it, and a ChRIS deployed earlier is offered ADD WEB INTERFACE. Sessions on a cluster share one pod, so they have no terminal and start no programs there.
- c1f1134: Add, change and delete the users of a ChRIS on an OpenShift cluster. The TD controller's CHRIS view does it, as do `chris user` and `chris passwd`. `chris status` lists a cluster's ChRIS with its accounts. The deploy's card no longer says STOPPED in the pause between two steps, and RUNNING names the step it is on.
- e44519d: See each part of ChRIS start while it is deployed on a cluster: Orthanc, PFDCM, oxidicom, CUBE and the rest. A deploy also waits until no older pod is left before it calls a part running, starts oxidicom again when RabbitMQ restarted after it, and after a failed smoke test goes on from the deploy, which puts right what the test found. ADD USER offers the groups CUBE holds as buttons, a step that has not started says PENDING, and the admin of a cluster's ChRIS gets its groups and home folder.
- 2ab19f2: The log on the cluster, VM and script screens now opens, shuts and resizes. Press the rounded end of its bar to open or shut it, and drag the bar to size it; ARGUS keeps your choice.
- 2536b03: Choose where Orthanc keeps its studies on a cluster: with CUBE's files, or on a disk of its own. On the TD controller's CHRIS, COMPLETE brings ORTHANC STORAGE; in a line it is `chris deploy --studies shared` or `--studies <GiB>`. Sharing is the default and has no size; a disk of its own can grow later and never shrinks. Where ChRIS's files are on a file store, DATA now says that it grows as files arrive instead of showing a size.
- f400f1f: Change the PROFILE of a running ChRIS on an OpenShift cluster from the screen. On the TD controller's CHRIS, choose another PROFILE and press SWITCH TO COMPLETE; the plan is shown and asked about before anything changes.
- 7270c14: The cluster screen now shows a route map from sizing to an open ChRIS, and one card with what to do next. Press a stop to see its steps. The card deploys ChRIS on a finished cluster and resumes a build or a deploy that stopped. CHRIS sets the name, address and certificate. The screen works on a phone.

  ChRIS deploys now show each phase as it moves, a deploy whose session ended says so, and the script + NEW runs no longer stops when a cluster passes more than ten checks.

### Patch Changes

- 3f67f53: ARGUS says when it loses its connection, and reconnects by itself. A page left on a sleeping tablet no longer shows old state as if it were current.
- f541ca6: A Trusted Domain shows what it will cost once built until billing starts, at the same price BUILD asks with.
- 3b24732: A deploy that adds to a running ChRIS says what it is adding, such as the web interface.
- 3b24732: Signing in no longer shows a token dialog for a moment. The page says it is loading, then connecting, until your session is on the screen. If the session cannot be reached, it offers to try again or to sign in again.
- f541ca6: The step tiles of a Trusted Domain fit their text on any screen: no name, state or count is cut.
- Updated dependencies [62c4be4]
- Updated dependencies [d07f5bf]
- Updated dependencies [96952eb]
- Updated dependencies [c1f1134]
- Updated dependencies [f541ca6]
- Updated dependencies [e44519d]
- Updated dependencies [2536b03]
- Updated dependencies [7270c14]
  - @fnndsc/menu@0.46.0

## 0.61.0

### Minor Changes

- 311ba50: The INDEX row counts feeds, reads RETRYING with the next try instead of FAILED, and an ON DISK row says what is kept.

  `FEEDS 1,200 / 5,035 INDEXED · RETRYING · TRY 3 AT 15:42:10` keeps the running hue, with the last error in its title; `ON DISK 1.3 MB · 5,035 feeds · 15:38` stands below it while saving works, and gives way to FAILED: ON DISK when a write fails. The status strip says FEEDS and RETRYING the same way.

- 53abb22: SIZE offers COMPACT and BASIC, OpenShift with one control-plane node, now that stratus adds workers after the install.

  The control plane's NODES lever reads 1 or 3, never 2.

- ad19ee4: A cluster's step in flight breathes, reads RUNNING with a ticking clock, and says what it waits on.

  The tile's fill swings between not done and done about every 1.8 s while the build's task runs that step (still under reduced motion); THE CLUSTER AT A GLANCE's RUNNING and the BUILD pill say the step and its time. A step no task runs reads NO TASK RUNS IT, and one not heard in three minutes reads LAST HEARD RUNNING; while a build runs unfollowed, the clusters are read again each minute.

- c859037: A new Trusted Domain on OpenShift can be given CUBE's public name on SIZE, beside its NAME.

  SIZE's NEW holds CUBE ADDRESS next to NAME, its placeholder the cluster's own `cube.apps.<name>.<zone>`. Left empty, nothing changes; given a host name such as `blt.chrisproject.org`, the tenant line BUILD sends carries it as `--param CUBE_HOST=<host>`, and a name that is not a host holds BUILD. `tenant.mise` takes `CUBE_HOST` (empty unless given, leaving the cluster's own host) and passes it to `chris deploy … --cube-host` when given.

- 1961e73: TEARDOWN shows every step stratus runs; the one being removed breathes red with a ticking clock and its job's progress.

  Each removal reads EXISTS or NOT COUNTED, REMOVING · 2:14 with what its Resource Manager job is doing, or GONE with when and how long it took; `mount` and `workers` now have rows. SINCE ticks each second. Every busy thing is drawn by one activity mark (`lcars/alive.ts`, `alive.css`) on one page clock: BUILD's tiles and strip keep the look they had, and a step its record says runs with no task reads NOTHING IS RUNNING IT. A followed task that has ended is drawn GONE within seconds even when its line never returns, and one silent for three minutes reads LAST HEARD, never RUNNING.

- baf959b: An OpenShift cluster stratus builds installs in FIPS mode by default; `cluster new --fips off` turns it off before the build.

  The spec carries `fips: on|off` beside `family:`, and the build's `cluster` step sets the installer's install-config override `{"fips":true}` when it is on. FIPS is set at install: once the installer has made the cluster, `cluster new` refuses another FIPS and says a change means a rebuild. A kept spec without the line, and a cluster found in the tenancy, read as FIPS off. The cluster spec model in menu carries `fips`. On the TD controller's SIZE, a pill at the end of the TIER row reads `FIPS: ON` (green) and a press turns it `FIPS: OFF` (orange) and back, BUILD's line then carrying `--fips off`; a standing cluster shows its FIPS read-only on SIZE and OVERVIEW.

- ee1c89a: SIZE offers tiers to start from, says what each block of levers sizes, and marks Red Hat's minimum and the suggestion.

  The cluster controller's SIZE opens a new cluster on STANDARD (3 control-plane nodes of 8 vCPU and 24 GiB, 3 workers of 4 vCPU and 40 GiB), its values in the levers. Pressing a tier sets the levers; moving any lever turns the tier to CUSTOM. COMPACT and BASIC, one control-plane node with one or two workers, are shown greyed until stratus builds a one-node control plane. Each tier's line gives its shape, its rate from the price list and what it holds. `cluster new` now refuses a control-plane node under 4 vCPU and 16 GiB, or a worker under 2 vCPU and 8 GiB, Red Hat's minimums, the same numbers SIZE marks.

- 25d20a0: A new Trusted Domain starts by choosing its type: VM or OpenShift, each with what it is and what runs ChRIS on it.

  - NEW TRUSTED DOMAIN, and the controller's door when the tenancy holds none, open TYPE, a listing of the types this surface can build. VM opens the machine's NEW · SPEC; OPENSHIFT opens the cluster controller on its NEW. The types are one declaration list (`DOMAIN_TYPES`), so a later type is one more entry.

- a7c62e3: porter runs in a stratus-only, local-only mode (`porter --tug`): this machine's stratus session, behind a one-time link.

  tug binds loopback only (port 4182 by default, any other address refused) and serves none of porter's ChRIS routes. The address it prints carries a one-time pass, taken on first load for an HttpOnly, SameSite=Strict `tug_session` cookie, after which the browser is sent on with the pass gone; a second use is refused. Every request must name tug's loopback address in its Host, and its Origin when it says one. Running tug again while one is up prints a fresh address for that one. The session runs on this account's own credentials (`~/.oci/config` when present), starts read-only, and is raised to MANAGE by a confirmation: calypso takes a local door (`CALYPSO_ELEVATION_CONFIRM`) and says `elevationBy: "confirm"` at attach, and ARGUS's door to MANAGE says THIS NEEDS MANAGE MODE at both doors, what the line does, and how to switch: the ChRIS password at a porter, no password at tug; SWITCH TO MANAGE and CANCEL. The session's stratus records are the operator's own (`$XDG_STATE_HOME/stratus`). A stratus session entered at `?land=domains` opens on TRUSTED DOMAINS. porter's ChRIS mode is unchanged.

### Patch Changes

- 9da46ca: A Trusted Domain's actions now sit in one row that is always in view, and its cost is in the body for every state. BUILD AGAIN opens on the torn-down cluster's own spec even before prices are read; an unbuilt spec can be resized on SIZE; FIPS on a rebuild can go back on. MODE and CONDITION are readouts, not pills; the run's view is called PROGRESS; KILL is never dropped while the build is followed. A torn-down cluster's cost names the file system its teardown kept.
- 71a8863: On SIZE, FIPS reads OFF and cannot be pressed, with the reason in its tooltip, while stratus cannot install it (#1681).
- d122b3b: The files panes take their home from the session, never from the user's name.

  Their trail starts at `~` under the home the prompt context names; a backend that names no home leaves the panes with none.

- 77a21e2: The stratus screens speak plain English: a protected cluster says how to unprotect it.

  The cluster controller, the VM screen, the script screen, the stratus tiles and the takeover chrome were rewritten line by line: short labels, active voice, the real command in backticks where the fix is a command, and every cost and every "nothing was changed" kept. The lock pills read UNPROTECT and PROTECT.

- 99f5f83: During a build, OVERVIEW offers only SPEND and the running BUILD, and says when PLAN and VERIFY return.

  They were drawn as PLAN · REFUSED and VERIFY · REFUSED pills, which read as a failure that never happened, and pushed the running BUILD pill onto a clipped second line.

- 685b053: Trusted Domains now read RUNNING or TORN DOWN, in place of BUILT, UP, SERVING and GONE. A VM busy with a command reads BUSY. The BUILT HERE badge is gone; only FOUND and ADOPTED clusters wear one.
- 1291920: The seat you are on in every gutter is drawn hollow, black with its own colour, and joined to the stage by a short bar. The page's own gutter now marks its current domain too, and a takeover's elbow stays solid when its first seat is the one shown.
- bf863d4: A new cluster's BUILD on SIZE asks the password first in a READ session, before the spec is written.

  It takes the hold of the tenant's play, as every other acting control does: dashed with the ask in its title where the session can be raised, `BUILD · REFUSED` with the reason where it cannot.

  With the head rolled away, the frame wears the same MODE pill at its top right, so READ or MANAGE always shows beside controls that act.

- 364a2c3: A running cluster step now breathes from black to an orange tint and back, so it no longer looks done.
- 8fff10f: The TRUSTED DOMAINS listing reads TORN DOWN instead of GONE, and a teardown step that finished reads REMOVED.
- f8b6ad0: Trusted Domains rows lead with their kind's glyph, and a machine's or cluster's name is a pill that opens it.

  A row's control is now one trait of the listing: a level declares its glyph or word, whether the row opens and its kind, and the listing draws the cell the same way everywhere, a capsule when the row opens and bare when it does not, clear of the column beside it. A glyph capsule shows its glyph larger in its kind's colour on a dark fill, lighting on hover, so it reads in the files browser and on TRUSTED DOMAINS alike. Any column can be declared pressable: its text becomes a pill, from the same capsule, where the row opens. The files browser, the PACS folds, the runs roster's OPEN and the GATHER cohort's fold use the control; on TRUSTED DOMAINS a machine shows a server, an OpenShift cluster the Kubernetes wheel and a host a box, and a host's name stays plain.

- 5349c0e: The discovery image copy now says how far it has come (`210 of 1,100 MB · 270 KB/s`), so a build never looks stalled.

  The `iso` step reports as its bytes move: the step's detail at most every five seconds, and a log line on each twentieth of the image and at least once a minute. ARGUS draws the line on the iso tile and the count on the running BUILD pill (`BUILD · RUNNING · ISO · 210 OF 1,100 MB`), and neither reads LAST HEARD while reports arrive. A cluster's step carries the count as `progress`, and menu's activity contract says it in words (`progress_text`).

- c8c08c2: A cluster that was torn down can be built again under the same name. `cluster new <name>` on a torn-down cluster writes a new record and spec, with FIPS off. The build mounts the file system the teardown kept. The last state is saved beside the new one as `torn-down-<when>.json`. In ARGUS, a torn-down cluster now shows a BUILD AGAIN button. It opens the SIZE screen with everything as it was: the sizes, FIPS and the CUBE address. You can change anything there, then press BUILD.
- 3eb28ef: The Trusted Domains listing shows each declared host and the CUBEs found on it, marked found and read-only.

  The controller's door asks `host status` beside the machines and clusters. A host row reads METAL · DOCKER or METAL · PODMAN, its address and each CUBE found there (version, address, UP or DOWN); an unreachable host says why. Host rows offer no lever, teardown, deploy or cost, and open nothing. With no machine, READING holds until a Trusted Domain is read or every read has answered, so a tenancy of hosts alone never shows TYPE first.

- b44ed5f: Each read on the OpenShift route says READING or WAITING; the gutter keeps its elbow; SIZE's values clear the scrollbar.

  Opening the cluster controller shows the read of the clusters until they arrive, never NO CLUSTER CHOSEN. A line in flight (`cluster <name>`, `cluster plan`, `spend`, `cluster verify`, a lock, `cluster new`) and the clusters read again after it are said at the head of the view and in the header. SIZE says it reads `cluster size`; a family pressed holds its fit, cost and BUILD until its read answers, and a read that answers nothing says NOT READ. One note, the one READING THE TENANCY wears, says all of them. On SIZE a scrollbar no longer lies over the levers' values or the rates' last digit, and on a phone the body is one column.

- 1321083: The Trusted Domain controller says READING THE TENANCY while it reads, instead of showing the script library.

  Every open of the controller shows a transient until `vm status` answers: the stage and one pulsing note say what is being read, the rail offers no pane and the machine pills are held, so nothing can be pressed on a seat not yet read. The seat the open chose follows when the answer lands; an open that fails returns to the door.

- 3f8375d: The new Trusted Domain's TYPE screen offers this machine's Docker or Podman as HOST, and each type is a pill to press.

  Pressing HOST declares this machine at once (`host new local --local`, run through the console) and shows TRUSTED DOMAINS with the host and the CUBEs found on it. Once this machine is declared, HOST stands greyed, says what it is declared as, and opens nothing. VM, OPENSHIFT and HOST wear the same pill as a Trusted Domain's name. The line that sent a host to the command line is gone.

- 003499f: SIZE's tiers give every OpenShift worker 8 vCPU / 40 GiB, so ChRIS's own pods leave room for plugins on each worker.
- Updated dependencies [9da46ca]
- Updated dependencies [685b053]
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
  - @fnndsc/menu@0.45.0

## 0.60.1

### Patch Changes

- Updated dependencies [1c4b6a5]
  - @fnndsc/menu@0.44.0

## 0.60.0

### Minor Changes

- d39938b: A stratus home leads with its ChRIS and lists the clusters and machines they stand on as one FOUNDATIONS tile. CHRIS has a row per ChRIS the session knows: the ChRIS deployed on each kept VM (profile, address), one found on a VM by its tag, and each cluster whose build reached its ChRIS step (DEPLOYED, DEPLOYING, or the failed state in red). A row opens the controller of its foundation, and the tile runs `chris status` in the console. FOUNDATIONS replaces the OPENSHIFT and VIRTUAL MACHINES tiles: each row names its kind (CLUSTER or MACHINE), the figures MACHINES and CLUSTERS open the VM and TD controllers, and the bill is summed per currency across both. ChRIS are still read from their foundations' records until the kernel gives a ChRIS a record of its own.
- 0081f93: The stratus home leads with TRUSTED DOMAINS, then SCRIPTS, then FILES. FOUNDATIONS is renamed TRUSTED DOMAINS, the CHRIS tile is gone, and a composition can place tiles before FILES whatever its home holds.
- 178d181: The controller lists every Trusted Domain with what it stands on (VM or OPENSHIFT), clusters beside machines. The tile counts Trusted Domains and reads OPEN THE CONTROLLER, and + NEW TRUSTED DOMAIN begins one.

### Patch Changes

- 4e0ed6d: A stratus folder is a folder to every tool: its handle reads DIR, not FIL, and Tab completes it with a slash. du, expect and the file verbs walk into it too. Each asks the backend's look instead of comparing a type to dir by hand.
- 65a708f: A stratus folder (a region, a limit, a shape, a compartment) opens and selects in the files pane like any folder. The engine marks each listed item with whether its backend says it holds other items, and ARGUS reads that mark instead of its own list of folder types.
- Updated dependencies [65a708f]
- Updated dependencies [a962fb5]
  - @fnndsc/menu@0.43.0

## 0.59.5

### Patch Changes

- 8cd9433: A shared feed whose folder CUBE refuses says Permission denied and who can fix it, never an empty pane. When a path under someone's `feeds/feed_<id>` lists as absent, the native mount asks CUBE for the feed and then for the folder the feed names; a 403 there is reported as `Permission denied: feed_<id> "<name>" is shared with you by <owner>, but CUBE refuses its folder (filebrowser <id>); <owner> can share it again`, in place of "No such file or directory" (CUBE's path search hides a refused folder as if nothing were there). cumin adds `HolderClient.feedFolder_refusal` and `feedShareRefusal_say`. ARGUS draws a place that would not list in the pane's field, ACCESS DENIED for a permission refusal and COULD NOT LIST otherwise, with the session's words whole and the row marked: inside a node's overlay the refusal used to land on a state line the overlay does not have, so opening a node's `data` link there did nothing visible.

## 0.59.4

### Patch Changes

- 0fb688c: Close Round 4 S1 findings, redirect/pipe status propagation, and daemon/porter liveness guards.

  How: ARGUS honours `?ws=` only when `__ARGUS_DEV__` is active, keeps dormant group snapshots in `sessionStorage` without canvas thumbnails, and clears `sessionStorage` and `argus.*` `localStorage` keys on `LOG OUT`. `stratus` cluster teardown sweeps unattributed `openshift-tags.*` block volumes only when the compartment is the cluster's own (`clusters/<name>`). `chili` resolves only the parent path (`entry: true`) in `files_rm` and `files_mv` so links are removed or moved as links rather than their targets, refuses `<group> delete <searchable>` when `<searchable>` parses to zero `key:value` filters, and applies `.exitOverride()` to nested Commander programs. `brasa` propagates command failure status through `>` / `>>` redirects and `|` pipelines, refuses unresolved references before truncating a redirect target, and checks `surface_get()` in `capability_require`. `cumin`'s `pacsRetrieve_delete` falls back to `apiRoot_read(client)` when `auth.cubeUrl` is absent. `calypso` attaches error listeners to client WebSockets and host pipe `stdin` streams, and `porter` catches detached recovery/settle promises and bounds `docker exec` by a 10 s timeout and 1 MiB output limit.

## 0.59.3

### Patch Changes

- 6cfbb47: A closed pane lets go of everything it took. The image viewer no longer leaves volumes behind in memory, and a closed feed graph or machine screen stops working in the background.

  How: the image engine keeps its metadata provider and its load-failure listener and removes them when it is let go; each volume it makes is released when the layout that used it is replaced (a slab build no longer adds one per build), and an engine let go, or a layout replaced, while a volume is being made installs nothing when the volume arrives. The feed graph pane disconnects its observers (two were on the document), removes its window listener and stops its timers. A listing can be let go: its listeners go through one signal, its observers are disconnected, and a column drag in hand ends. The machine screen stops its run tick, its lever wait and the script screen's standing poll, and starts none after it has been left.

- 8975815: A closed image viewer, volume viewer, SLAB scene or /bin diagram gives its graphics contexts back at once.

  A closed image viewer loses the seven WebGL contexts Cornerstone's pool holds for it; a volume viewer cleans its niivue up and loses its context; a SLAB scene deletes each vtk object it made, its render window and its interactor (which kept listening on the document), then loses its context, and one whose first render fails lets all of that go before the failure is passed on; an orrery scene's renderer is disposed, then its context lost, then its canvas removed, once however often it is closed. Before that it lets go of what every renderer on the page draws with: three.js's lit-surface table (noted while the scene still holds a lit sphere, so a diagram switched to stars, or a molecule zoomed into and out again, before closing lets it go too), the shape every sprite is drawn with, the nebulae's glow and the one tube. Each renderer that drew one left a listener on it holding the renderer's context, so every closed diagram stayed in memory (some hundred kilobytes a round); a scene still open uploads the small things again on its next frame. Each is let go on its own: one whose letting go throws keeps none of the others, nor the renderer, from going. A renderer whose own store cannot be read finds nothing and is let go all the same: its context lost and its canvas removed whatever the reading met. A split Files pane closed with a /bin diagram on stage disposes the diagram. The LCARS voice schedules nothing while the browser holds its audio suspended: every cue asked before audio ran was kept by the browser for good (some thirty thousand audio nodes over a ten-round smoke lane). The console's transcript keeps the newest five thousand lines, as the terminal's scrollback does: notes written while the terminal was the console grew it without end. The block a running command streams into is never the one dropped, so its output still lands on the page, and each line it completes counts toward the five thousand. Until now each closed scene held its contexts until garbage was collected, and Chromium keeps sixteen. The layout's dividers no longer leave two window listeners behind at every render, and a listing's field lets go of its observers and listeners when the next render replaces it or its pane closes. The smoke suite has a `scene-disposal` lane, on the run's own synthesized series, volume and feed whatever the environment names: it reloads the page with every WebGL context watched from the first; over twenty measured rounds, after one warm-up, it opens and closes the image viewer, its SLAB scene and a /bin diagram, checking each context drew and is lost while still held, before any collection (a SLAB's own context, the one on the canvas its pane shows, must complete a draw after the switch, apart from the stack beneath it, and a context the close itself makes is checked too, for a kept scene as for any other); it shows the primary DAG and the universe again on the context already seen, none made; it reads the heap after every round (the median of the last three within a tenth of the median of rounds six to eight, once caches and compiled code are warm, and a robust climb from round nine on under a tenth of a megabyte a round, so a steady leak of a megabyte a round stays red) and the page's listeners; and it keeps one viewer drawing while another beside it closes, each close watched on its own. Last, only a kept scene's first context is spared: every other context the lane made must be lost. `SMOKE_ONLY` and `SMOKE_SKIP` take scenario names or their starts, never a pattern, and a scenario `SMOKE_ONLY` names that never ran, or ran and skipped every part, is a red.

- 730da29: cp and mv put things where a shell would, and several sources go only into a folder proved to be one first.

  The mount alone chooses where a copy lands: `cp -r src dest` makes `dest` the copy when nothing is there, `dest/src` when `dest` is a folder, and when `dest/src` is a folder already its children merge into it create-only (a child held there is refused and said), never `dest/src/src`. brasa hands the destination over as written, with the name the source was written with before any link on it was followed (fond's `CpOptions.name`), so `cp -r mylink backup/` gives `backup/mylink` holding what the link points at, and `cp -r . dest` or `cp -r /home/ada/study/. dest` is named after the folder `.` stands for. That name is one component, which the mount checks: empty, `.`, `..`, a slash or a NUL is `EINVAL`, and the path it makes must sit directly inside the folder chosen. A PACS series copied into a folder lands at `results/Series_<uid>_<desc>`, one level down, as its help says. Since PACS always lays series out under the destination, it settles the destination before anything is retrieved: a folder there is copied into; nothing there, directly in a folder, is made create-only (a folder that turns up before it is made is `EEXIST`), so `cp -r …/Series_X results/` with `results` absent makes it as before; a file, a name two holders share, no folder above it or a proof that failed refuses with its errno and nothing retrieved. With `intoFolder` the folder must be there already. The destination is proved one folder again after each series is retrieved and before it is copied; one lost meanwhile ends the copy with what happened (`1 of 2 series retrieved, none copied; the rest not retrieved`) and retrieves nothing more, and so does one lost while a series is copied, proved again once that copy fails. A series CUBE already holds, copied to a folder inside the one it is registered in, is `EINVAL` before the destination is made or anything retrieved, the registered path resolved as the copy resolves it (`…/SE1/` is `…/SE1`); when that register cannot be read, the copy is refused whole with `EIO`, whatever the destination, nothing made or retrieved, saying why and to try again. A destination PACS made for the copy is left when no series went into it whole, and the failure says only what the copy did (`results was made for this copy, and this copy wrote nothing there`).

  `cp` and `mv` with several sources, with `-t` or `--target-directory`, and `mv` with a trailing slash, prove the destination one folder once, before anything is copied or moved: nothing there, a file or a link, a folder and a file sharing the name, or a proof that failed refuses the whole command, says the target and why, reports every source not done and exits 1. A mount that does not take entries into a folder (the tag projection) is refused up front the same way; a one-tag rename is asked of it as before. With the folder proved, each act is asked with fond's `CpOptions.intoFolder` (or `RenameOptions.intoFolder`), and the mount refuses anything but one folder there with nothing written (`ENOENT`, `ENOTDIR`, `EPERM`), so a destination replaced after the first proof is caught too. A provider says whether it honours this with `intoFolderOffered` (the native mount, the memory mount and PACS do), and the dispatcher answers `intoFolder_offered(path)`.

  The dispatcher checks every path a mount is about to write once the mount has settled it (`CpOptions.finalPath_check`, `RenameOptions.finalPath_check`): a path another mount owns, or one below a folder of mounts, is `EXDEV`, and a copy into what is copied, judged on resolved paths and through an alias, is `EINVAL` (PACS's own copy and a copy of the memory mount's `/` included). A copy within one mount is that mount's to make or refuse, a mount that copies out included; PACS refuses a destination in itself with `EXDEV` before anything is retrieved, and a copy out of it into any mount but the store is `EXDEV` as before. PACS's copy answers with the errno of its refusal (`ENOENT` for a folder required and not there, `ENOTDIR`, `EPERM`, `EXDEV` for another mount's), not `EIO`. The native mount asks it of a copy's final path and of every entry below it, PACS of each series folder and everything in it, the memory mount of each entry it copies, and a move of the place it derives before it moves anything, so a folder named `etc` copied into `/` with `/etc` mounted never writes a hidden `/etc`, and a mounted subtree below a copy is left as it was.

  A file copied into a folder (named as the destination, or with `-t`) is stored only once that folder is proved one again after its bytes are read, so a folder gone meanwhile is never made again by the upload; one gone after that, by the time the store proves the file's own path, is `ENOENT` the same (salsa's `file_store` takes `folderRequired`, and an `absent` proof says `folderAbsent` when the folder above it is proved absent too). A copy of a folder carries the first proof of its root through the read of its source: a root proved free where a folder turns up before the copy makes it (CUBE answers that one was there, or that one is there with its maker unknown) refuses the copy with nothing written, an empty source included; once the source is read and before anything is written, the folder the root goes into and what holds the root's name are proved again, each through its own parent, so a folder gone meanwhile is never made again by the copy's first folder, and a name taken, or a file turned up beside a folder to merge into, refuses the copy with nothing written; a folder proved there for a merge is copied into only if it still stands. A copy that falls short says so as its refusal, with the first refused entry's errno (`EEXIST` for a name held, `EXDEV` for another mount's): the first entry not copied and why, how many of how many, and how many below a refused folder were never tried; a refused child folder, a refused or cut-short listing, a folder that could not be proved, a name two holders share and a link each count, and the copy fails. The memory mount copies create-only too: a file never replaces a file or a folder, and a held child is refused with what is below it kept.

  A listing of a CUBE folder that could not be read is never an empty folder or a missing one. salsa's `files_listOutcome` answers `empty` only for a first page received whole, a list of items with none in it and no count of rows the server did not send (cumin's `ChRISResource.firstPage_isWhole`), and a walk with rows whose pages count more than the server sent is answered `incomplete`, as one cut short is; a walk that fetched no such page, or a folder lookup that failed, is `refused`. `ls` of a folder returns no rows only when its three listings were each read and empty; a refused listing beside rows read is said and the rows kept, and with no rows it fails with the reason. When no listing could be made, the folder is opened fresh, and one there is listed by its id, each of its three listings asked, a refused one said beside the rows the others gave (an error only when none gave any); only then is its parent asked, through the whole proof of the path, and only an absence proved there is "No such file or directory" ("Not a directory" for a file). Nothing in this answers from a cached listing or the memo of folder lookups. A folder of mounts whose store could not be read still lists its mounts, and the store's failure stays as the listing's diagnostic unless the store proves nothing is there; brasa shows a listing that said it could not read part of a folder with that reason, and no reader that keeps listings (`ls`, the refresh behind a stale listing, wildcard expansion, path completion) keeps it or announces it as whole, so the next `ls` reads it again; nor does any of them, `ls -d` and the leaf lookups through a parent included, keep a listing whose read began before a change to its folder (the cache's stamp is taken before every read). `ls` keeps the rows it read in its model and fails; `ls -d` says "No such file or directory" only under a parent read whole, and otherwise the path's own read's failure. A kept listing gone stale is no whole listing either: wildcard expansion and `ls -d`, and the leaf lookups `ls` makes through a parent, read the folder again rather than act on it. A wildcard over a folder not read whole, at any level of the pattern, or over a container that would not list (a folder, a mount, or a kind the backend's look holds others in, such as a stratus region), refuses the command before anything is acted on, with the read's reason; `berth anchor`, `berth close`, `gather add` and `grep -r` say such a folder instead of reading part of it as all of it; `gather add` takes a path's kind from its parent's row for it, and a parent whose read was refused outright, or threw, is no proof of absence either. `ls` of several folders keeps each one's header, a partial one's included, and one whose parent cannot be read (a folder is what lists as one; `/etc` and `/proc` refuse a listing of one of their files as `Not a directory`, so `ls /docs /etc/passwd` draws `passwd` with the files, and a job's `note` or `title` is named from its feed's row), says what a partial one could not read under its name, and carries that reason in its model as `unread`; argus's files pane marks such a listing PARTIAL on its state line, with the STALE warning's look, and says per path what could not be read. Completion keeps only what a whole listing listed (never the names it offers at `/`, which it offers whether the root's listing was kept or read, nor the plugins alone as `/bin`), and runs its reads on an error stack of its own, so a TAB leaves nothing for the next command to say. A target folder whose proof throws refuses `cp` and `mv` with several sources whole, saying why.

- caccdd3: A displaced sheet cancels only its own question; a refused view or a cancelled door stops a replay.

  The session's question sheet, displaced by the password door, used to abandon whichever pane question was newest, so an unrelated pane lost its controls while the sheet's own console line stayed taken; it now withdraws its own bar and frees its own line. The share sheet and a received view's sheet stand through the same owner as the door, so opening one settles the door as cancelled instead of removing it and leaving it waiting. A colleague's view refused inside a desktop, or a MANAGE door cancelled during a replay, now fails the run: the lines after it do not run, and a relayed load answers as an error.

- 02ad86f: A line ends with the status of the last command it ran, so `cd /nope || pwd` exits 0 and a script line like it goes on. The session's exit status is the one word on whether a line failed: each command of a list starts from a cleared status, a command that answered an error with no status set ends 1, a host command (`!…`) ends with its own code (128 plus the signal's number when a signal ended it, 143 for SIGTERM, here and on the daemon's host), a line or a command of a list that throws ends with the failing status it set or 1, and a list ends with the last command it ran. Everything that judged a line by "any error answered" now reads that status: `chell -c` and `chell -f` (each exits with the code its own line ended with, heard as the line ends, so a joblet settling afterwards never changes it), `play` and scripts, a capture (`X=$(…)`, judged from a cleared status; one that failed leaves the name as it was and ends with the command's own status, so `X=$(!exit 7)` ends 7), a joblet, the daemon's `result` status, a remote `chell -c` and argus's screens, the TD controller's included; an answer's errors are read only from a daemon that sends no status. A line that is stopped (STOP, Ctrl-C) runs nothing after the command it stopped, `a || b` and `a; b` alike, and a list it cut short ends with its failure, or 130; `play` starts no manifest line once a STOP is taken (one taken while the manifest is read runs or previews none, and fails a manifest with no lines, saying no command ran; one taken while the play gives the session its place back fails it too), and fails, though a question in the line was answered no first; a plain no still ends the play as a choice. A host command stopped on the daemon's host ends 130 though it then exited 0, and one stopped before it started never starts. With `-e`, a command that fails ends the list (not only one that throws) unless a `||` or `&&` after it guards it, as `sh -e` does.

  A password login that fails no longer ends the process: cumin's `connection_connect` rejects with what failed, in words (CUBE refusing the credentials, an untrusted certificate, an unreachable host), and the caller says it. A wrong password given to `connect` inside a session no longer ends the session or the daemon hosting it; `chili connect` run on its own still exits 1. The `debug` option of `connection_connect`, which only chose between throwing and exiting, is gone.

  `sudo` says a failure as what failed: a question that could not be asked as itself, a sign-in that failed as `could not sign in as <user>` with the reason (a refusal, a certificate, an unreachable CUBE), and a command that failed as the administrator as `sudo <command>: …`, never all of them as "authentication failed".

  A search CUBE refuses is refused. cumin's `resources_getList` used to ask again without the search and redo it on that one page by substring, so chili's `--search` and `files delete <field>:<value>` could answer, or delete, every substring match on one page; they now say CUBE's refusal. Nothing of the query before stays readable while CUBE is asked, so a refusal never shows the last query's rows, and a query that came back with nothing (a bounded or searched page that did not arrive) answers no rows: its rows are never read by asking again without the search. Only a resource whose last read named no search or bound loads its whole collection when its rows are read, so such a read that failed is simply read again; of reads that overlap, only the newest one's answer is kept, and an older one gives its own caller nothing (a walk it was part of fails rather than read the newer one's rows). cumin's `options_simplify` is gone.

  Removed, since nothing called them and neither could do what it said: salsa's `plugin_assignToComputeResources` (it wrote no assignment and answered true), and fond's `errorStack_configure` with cumin's re-export of it (the stack is made once, as imported, so it changed nothing).

- 4633486: After a refused token, the next one is tried on the same page: the page no longer reloads to try again.

  How: the page used to wire every listener and timer and only then attach, so a refused attach left it wired, and 0.59 answered that by reloading the page before the next attempt. It now attaches first (`ArgusClient.session_attachHeld`): the socket is opened and acknowledged before anything is wired, and whatever the session sends meanwhile is held with that socket. The page installs its handlers, binds its client and applies what the attach said; only then is what was held handed over, in order (`held_release`), so a later word of the session wins over the attach's; only then is READY said. A refused attach has wired nothing, so the form takes the next attempt in place. If the session goes away while the page is setting up (it is noticed at once), or anything fails after the attach was acknowledged, nothing is said ready, the client's handlers are taken away and its socket closed (`held_abandon`), and the page is left at once for a clean one that shows the form and why.

- 4f6862c: A teardown asks its name typed back, and a cluster build wears YES · BILL, by what the question is for, not its words.

  Rewording a stratus question no longer changes how a screen offers its answer. `vm teardown`, `net build`, `net teardown`, `cluster teardown` and the three questions of `cluster build` (what it makes before billing, resuming a billing build, starting billing) each carry a purpose and the name of what they act on; `repl_question` takes the same `about` its siblings take. `STRATUS_PROMPTS` in `@fnndsc/menu` says what a yes to each does (destroys, bills, acts) and which name is typed back; the script screen's strip and the TD controller's read it, and their patterns over the words are gone. A network built now reads in the plain tone (nothing a network is made of bills), and the question that makes a cluster's free things before billing reads YES, not YES · BILL.

- 4f6862c: A READ session holds exactly what the engine refuses: `vm keep` and `chris plugin sync` no longer stand as if they ran.

  Which stratus lines act outside this host was said twice: by a pattern in ARGUS and by a check inside each verb, and the two had drifted. Both now read one list in `@fnndsc/menu`, `STRATUS_ACTING_VERBS`, with `stratusLine_acts`. Each stratus verb that refuses in READ asks `tierRefusal_get` by its name in that list, so a verb missing from it does not compile; the refusal reads as before.

- 1662780: A page somewhere else can no longer act on your session through your browser, and passwords can be tried only so often. A browser sends the door's cookie with any request to the door, whoever wrote the page that made it; porter acted on that cookie alone. It now takes a request that changes something on the cookie, a login by password, and the upgrade that opens a session's wire only when the request's `Origin` is the door's own, and answers 403 otherwise, saying what it answers as. A program with a door token and no cookie is not asked.

  **A porter behind a reverse proxy must be told its public address**: set `PORTER_PUBLIC_ORIGIN` to what browsers type (`https://porter.example.org`; several are comma-separated). Unset, the door answers only as `http://127.0.0.1:<port>` and `http://localhost:<port>`, and every login made through the proxy is refused with a line that says so. porter prints the origins it answers as when it starts. Set `PORTER_TRUSTED_PROXIES` to that proxy as well (`loopback` when it runs on the same machine; an address or a CIDR range otherwise): the door no longer believes `X-Forwarded-For` or `X-Forwarded-Proto` from whoever connects, and without it every visitor is counted as the proxy. `chris deploy` with a porter writes both settings itself.

  calypso asks the same of an attach: no `Origin` (a program), the daemon's own page, or an origin named in `CALYPSO_ORIGINS` (a development server on another port). A download is stopped by `POST`; a `GET` of the stop address is answered 405. ARGUS sends the `POST`.

  chell says the door's origin on its password logins and on the wire, so an older chell is refused by a newer door at a password login and at attach: upgrade chell with the door. A login with a door token is not affected at the login, and is at the attach.

  Failed password logins are counted: ten a minute from one address and five a minute against one name, taken up before CUBE is asked; past that the door answers 429 with `Retry-After`. Only a password CUBE refused counts: CUBE being down or unreachable holds nobody. Device codes: ten a minute per address.

- db4b415: Leaving the VM controller or the script screen stops every clock it started, by one call.

  How: the two screens are one class over another, and each kept its own timers as fields of its own (the header's tick, a price asked a moment after a lever moves, a standing read again, a run's one-second tick), so leaving had to remember each in both. They are now held by name in one place (`ScreenTimers`) and stopped together; nothing starts on a screen that was left. The script screen no longer draws while it is being constructed: it is made, then shown (`screen_show`, which opening a script or a machine does too), so the VM controller is whole before anything of it is drawn, and no longer needs fields set after the fact or a draw that returns early on its own unset state. Nothing an operator sees is laid out differently.

- 6401a32: A machine's build, a password set from its row and a PACS export follow what the session says happened.

  None of them reads the words a line prints any more.

  How: four places in ARGUS decided from wording. A VM build now sends a step event as each of its tasks begins and ends (`stratus.vm.step`: the machine, the step, begun, done or failed, and a plan's counts), and the VM controller draws the run from those, taking only the events of the line it sent itself. A question carries the id of the line that raised it and, where its command names them, what it is for and about (`purpose`, `subject`; `repl_confirm` and `repl_questionHidden` take them): the controller answers a password question from its row only when the question is that row's own line's, for that machine and account, named for that purpose and of the kind expected, and offers YES and NO when a question wants a yes or a no. A line is read as declined from the `line.declined` model and as failed from the session's own error. `pacs query --csv-to` names the file it wrote in its answer's model (`written`), and the PACS pane shows WROTE from that. `desktop load` and `desktop save` act on whether the session did what was asked. A daemon or a surface from before this still works: the new fields are optional, and a question that names nothing is the operator's to answer.

- 8eed0e8: Text written into a quoted attribute cannot end it: both quotes are escaped. `html_escape` now escapes `"` and `'` as well as `&`, `<` and `>`. ARGUS's prompt bar no longer writes markup at all: each segment is an element whose text and title are set as properties, so an identity or a path that reads as markup is shown as what it is. A quoted string in a `/bin` summary is now coloured as a string, which the highlighter always meant to do.
- cb3de69: A file, folder or name with a quote, a dollar sign or a semicolon in it is acted on as itself by every button and form.

  How: `@fnndsc/menu` gains the one way a surface writes a value into a line for the mise shell: `arg_quote` (single quotes, in which the shell takes every character literally), `word_write` and `path_write` (bare when the value is one plain word, quoted otherwise), `path_quote`, `home_path` (the tilde outside the quotes), and `line_split` and `script_lines` to read such lines back. ARGUS's buttons and forms wrote paths in bare double quotes, in which the shell still expands `$NAME`, or not quoted at all; all of them now go through these. A line shown in the console therefore reads `cd '/home/u/my folder'` where it read `cd "/home/u/my folder"`. ARGUS's own verbs (`file`, `pane`, `desktop`, a saved view) honour the same quotes, so a view can name a folder with a space in it, and a view from elsewhere is judged by the allow-list on the same words that would run. A run line's `;` and `--` inside a quoted value are no longer taken for the line's own.

- d14c047: A token that is refused no longer leaves the page's buttons firing twice on the next try.

  How: the page's start is in a module of its own and begins one attach at a time; pressing Enter twice wires the surface once. After an attach that failed, the next attempt reloads the page and the fresh page attaches with the new token, carried in the tab's session storage for that one load and never put in the address. An attach whose socket closes before the daemon answers is rejected instead of waiting for ever.

- bc7547c: An empty or relative XDG folder variable no longer puts caches and state beside the working folder.

  `@fnndsc/fond` exports `xdgDir_resolve(kind, env, home)`: the XDG variable for `config`, `state`, `cache` or `data` when it is set to an absolute path, else the folder under the home; cumin's caches and config, salsa's pipeline packages, stratus's records and scripts, brasa's runner and query records, chell's settings (on Linux; macOS and Windows keep their own folders), door file and history all use it. It also exports `home_expand` (`~` and `~/…` made the home folder), which stratus uses; porter makes a credential path absolute over it, so a `~name` path is no longer read as the home folder. Porter's state root and its berth layout are calypso's (`@fnndsc/calypso/berth` exports `porterStateRoot_resolve`, `porterSessionRuntime_path` and `berthFolder_pathIn`): an empty `PORTER_STATE_DIR` is unset and a trailing `/` is dropped, the same in porter and in calypso's berth scan; porter's `porterStateDir_resolve` is removed. The names one mise program hands another are `@fnndsc/menu`'s (`ATTACH_TOKEN_ENV`, `TERMINAL_ID_ENV`, `CONSOLE_ENV`, `HOST_CONTROL_ENV`, `DOOR_HOST_ENV`, `BERTH_ANCHORS_ENV`, `BERTH_OUTGOING_ENV`, `BERTH_IMAGE_ENV`); calypso and chell no longer export `ATTACH_TOKEN_ENV`, chell no longer exports `DOOR_HOST_ENV`, brasa no longer exports `URL_DOOR_ENV`, `BERTH_ANCHORS_ENV` or `BERTH_OUTGOING_ENV`. The stratus→porter deploy contract is menu's too (`PORTER_ENV_NAMES`, `BERTH_LAUNCHER_ENV_NAMES`, `PORTER_DEFAULT_PORT`, `BERTH_LAUNCHER_SECRET_FILE`, `BERTH_POLICY_FILE`), so a renamed variable does not compile on one side only; stratus no longer exports `PORTER_PORT` and porter's `PORTER_DEFAULT_PORT` is menu's. The daemon's settings a porter passes through to a session are calypso's list (`@fnndsc/calypso/settings`: `OPERATOR_SETTINGS_ENV`, with the elevation door's names), so a new setting is not stripped. `@fnndsc/menu` exports `bytes_format`, which the DICOM readout and the image bar share; brasa no longer exports its own. In ARGUS every pane finds its template's parts with one finder (`pane_find`), and the roster, a feed's facts and the files pane share one compact size form.

  Nothing is migrated. A setup that ran with an empty `PORTER_STATE_DIR`, or an empty or relative `XDG_CONFIG_HOME`, `XDG_STATE_HOME`, `XDG_CACHE_HOME` or `XDG_DATA_HOME`, kept its caches, records and porter state beside the working folder; it now reads and writes under the home (`~/.local/state/porter`, `~/.local/state/…`, `~/.cache/…`, `~/.config/…`) and finds none of what was left behind. Move those folders, or set the variables explicitly to absolute paths. A relative `PORTER_STATE_DIR` is still taken as given.

- 5a9e6f3: An option typed on a script or VM seat stays under the hand: a space before the next word is kept. The whole seat was drawn again at each keystroke and the field rebuilt from the trimmed value, so a value with a space in it could not be typed, and whatever was being composed or undone in the field was lost. The line, its state, the column beside the form and SAVE are now brought up to date where they stand.
- 2f75ae6: With ANON ON, the PACS pane asks only with `--anon` in force and draws only the answer to its own question.

  `--anon` is put into the line as an option even when it was edited out, and a line it cannot be put into with certainty is refused rather than run. An answer from elsewhere while ANON is on is not drawn: the pane says the answer is hidden. A query that fails, or is stopped, leaves nothing for a replay or an export to stand behind, and an answer under a query id the pane once asked does not inherit its line. A line the pane cannot read whole (an option the query does not know, a `;`, `&&` or `|`) is echoed as one fixed line, and `--fresh` is taken out of a replay only where it is the switch.

- 26419a8: The PACS pane exports or keeps for replay only an answer whose server CUBE lists, and says an export is unconfirmed.

  The server an answer says answered is written into the kept question once the strip's list names it; until then EXPORT refuses with a note and a desktop keeps no replay. A patient list must be named by an absolute path. An export's receipt is said only for the export last sent for the answer on stage, and is taken down when that answer changes.

- 203df58: With ANON ON, the PACS pane follows a pull to its end again, and names the series only by its stand-in.

  The pane keys each series by the real UID read from the path its row acts on, held in the pane alone, so a pull's progress marks the row pulled and its badge moves. Every note about a pull names the series by its stand-in and gives a failure in fixed words, and the console echoes `pull ‹anonymised series› &` while the real line runs.

- f8d3757: The PACS pane replays and exports with the server and patient list it asked, and keeps an anonymised question hidden.

  A question asked with `--anon` shows the fixed line on the tile and in the echo whatever the pill says. The pane's own queries and exports are answered to it alone, an export says where it wrote only for the answer still on stage, and a failed export says so in the pane. A replay or export asks the server that answered and the patient list where it stood when asked. A value option followed by a dash-led word is refused, an operator inside double quotes is read as a character, and a restored ordinary question asked under ANON says that ANON is in force.

- 8e5aff5: With ANON ON, the PACS pane's line is shown masked wherever it is echoed, and a replay or an export keeps `--anon`.

  That is the console, its mirror, the launcher's tile and a desktop replay's echo.

  What runs is the real line; what is shown hides every value that could name a patient, worked out from the line itself. A desktop saves the line that answered what is on stage, `--anon` and all, so restoring it asks the same screen-safe question; EXPORT writes that same answer's table, and an answer the pane did not ask for itself is neither saved for replay nor exported.

- 9b74e1e: With ANON ON, the PACS pane shows its line only as one fixed line, and writes every line it sends from its own question.

  The pane holds its question as terms and options, and writes each line it sends from them, `--anon` straight after the verb; a line typed into its field is read once with the query's own options, or refused when it cannot be read whole. The console's echo and its mirror, the launcher's tile and a desktop replay all show the one fixed line. A desktop replays a query through the pane, so its rows are drawn there. The pane owns an answer by the submission that asked for it, and a question that comes back with nothing says so where the waiting stood. EXPORT asks for a new destination, whatever the question was asked with.

- 2691e29: ARGUS reads listings, a feed's access and tags, runs and games by their shape, keeping the good rows of a mixed answer.

  Eleven places took an answer's model as whatever they expected it to be. Each now reads it through a schema in `@fnndsc/menu` (`fsListings_read`, `elements_read` and the shapes beside them), element by element where a list is read: a malformed block, entry or row is left out and named, the rest kept, and an answer of the wrong shape reads as none instead of failing later.

- 4e9047e: The frame, the PACS pane and the desktop wire and draw as before, each split into the parts it is made of.

  The page's wiring (`surface_wire`) runs the same steps in the same order, each step a function over one record private to the surface that names only the members it reads and writes (`app/surface*.ts`); the frame's sounds, header, console drawer, theme pill, landing and marks are modules of their own. The PACS pane's listing levels, pulls and badges, server strip, verbs over what is shown and receipts are owners reached through its face, with the badge, pull-end, series and answer helpers in modules beside it; ANON keeps every stand-in on display and the real UID in the pane's own memory, as it did. A desktop's capture and replay are functions over the trail of how its panes were born.

- a17f4b5: The console, the keys, the browser and the other host wires answer as before, each split into the parts it is made of.

  The browser's file reads, uploads, row and selection verbs and pane building, the keys' Esc steps, chords, pane keys and prefix, the console host's image and tags verbs, stage lines and target bindings, the drawer's handle, directions, CWD binding, frame verbs and graph children, the cohort's verb, handlers, panes and band, a node overlay's file view, element and close, the client's answers by message type, and the language's frame and pane subjects are functions of their own beside the wire that holds them. The asks, access, editor, /bin view, index instrument and universe pane builders lose their longest inner parts the same way.

- ad278c3: The files, RUNS, universe and image panes draw and answer as before, each split by what its parts own.

  The listing façade's declaration, its numbering and its levels are modules of their own (`roster/declaration.ts`, `numbering.ts`, `level.ts`). The RUNS pane's roster line (one timer for the roster walk and a jump's note), JUMP TO, the live watch, the view modes and the roster's listing leave its panel. The files pane's opened file, its cards with their previews, its columns and its entries are owners and a module of their own; each paint of the cards still wakes them with an observer of its own. The universe's verbs, remembered layouts, replay, lit plugins and title leave its panel; the image engine's probe, annotations, metadata and the loading of Cornerstone leave the engine, and the slab scene, a download's row and a pane's question are made of named parts. One ANSI stripper and one element maker serve every surface that had its own.

- a6cfd30: Flatten complexity and block nesting across the files, launcher, PACS, roster, universe, DAG, and image panes.
- ca21406: The cluster plan view renders `?` for an unknown action named `constructor` instead of reading `Object.prototype`.
- df12f05: Argus sanitizes rendered documents with DOMPurify 3.5.1. It fixes two high-severity advisories (GHSA-qm7q-q8h9-jg8q, GHSA-hrxw-jjj6-2g2j) in 3.4.18 and earlier; the sanitizer options argus passes are unchanged.
- 8c9b531: Internal: every test file a package holds is one its jest runs, and a suite with no tests fails.

  brasa's suite no longer passes when it finds no tests (`--passWithNoTests` is gone). salsa's four files under `test/`, which no jest root reached, are retired: two no longer compiled against the code (`files_move` left `files/index`, and cumin's mock lacks `identityChange_listen`), and every case of the two that still passed is held by a suite under `tests/` (`feedsIntents`, `salsaMisc`, `storeImport`). calypso's browser test is retired: it was skipped in CI, and the variable that would have forced it was set nowhere; a real browser attaching to a real daemon is what the nightly ARGUS smoke does every night. argus's smoke says by name each scenario it was asked for and `SMOKE_SKIP` left out, so the nightly's ledger records the skip. Each package's coverage thresholds are now read from `scripts/ratchet-baseline.json`, where a change may raise them and never lower them.

- fe49411: The games play and draw exactly as before; their longest routines are split into one step per thing they do.

  trek's printf, supernova, nova, attack, abandon, phasers, shields, events, help and the scans; the brasa games' file magic, QR encoder, moon phase, hangman and stopwatch; menu's aquarium, tetris keys, brain logo and DATA graph; and the ARGUS bridge's moves, scans, bursts and controls. Each game's transcripts, the C fixtures, QR matrices and the bridge's markup are pinned and unchanged, and the shape lint (`npm run lint:shape`) holds the games lane at no function over its limits, menu's ANSI parser aside.

- 569270b: stratus no longer reads harbor-oci checkouts: `cluster adopt --from`, `stratus --cluster` and `vm keep` are gone.

  - `cluster adopt <name>` keeps a cluster the tenancy holds by its `mise-cluster` tag, as before; `--from <checkout>` and `--stack-compartment` are removed, and a cluster folder from a checkout is no longer listed.
  - `stratus --cluster <name>=<checkout>` is refused as an unknown option.
  - `vm keep <name>` is removed: a VM build and a ChRIS deploy keep a VM's secrets in the tenancy as they go. A VM whose key the tenancy lacks reads `keyless` until a `vm build` or `chris deploy` from the host that holds the key keeps it there.
  - `@fnndsc/menu`: a cluster summary's `origin` is `built`, `adopted` or `found` (`checkout` is gone; an older daemon's `checkout` reads as no origin, the cluster kept), and `vm keep` is no longer one of `STRATUS_ACTING_VERBS`.
  - ARGUS draws no CHECKOUT badge and no "read from a checkout" note.
  - ARGUS no longer looks for a token handed over a reload: nothing has kept one since a refused attach retries on the same page.

- 346dc21: One grammar reads terminal escapes everywhere: a code cut across two writes or an OSC link no longer leaks into words.

  `@fnndsc/menu` holds the escape grammar, one ECMA-48 state machine: CSI and its one-byte C1 form, OSC to BEL or either ST, DCS, SOS, PM and APC to either ST, charset and two-byte escapes, CAN and SUB aborting, a long string control discarded with bounded memory, its kept payload counted in the UTF-8 bytes of whole characters. An SGR's `:` subparameters keep their structure, so `38:2::255:0:0` draws red and `4:0` ends an underline (`4:2`–`4:5` draw double, curly, dotted and dashed ones); a character cut between a surrogate pair's halves, or with a sequence between them, is handed over whole; chell's row counter counts what the terminal is actually handed; a byte stream keeps a leading U+FEFF as the string face does. It reads a whole text (`ansi_strip`, `ansi_width`, `ansi_present`, `ansi_tokenize`, and `ansi_renderHtml` rebuilt on it) or a stream (`AnsiTokenizer` for typed tokens, `AnsiPlainStream` for words, from strings or UTF-8 bytes), and a text reads the same however it was cut; `textChunkings_list` and `byteChunkings_list` give a stream reader's tests the cuts. It also states the terminal state mark (`TERMINAL_STATE_OSC`, `TerminalState`, `terminalState_render`, `terminalState_parse`, `terminalState_isRunning`) that chell writes and ARGUS reads. The engine's pipe and tee boundary, a joblet's log (each channel its own stream), `ls`, `lolcat`, the notes, stratus's plugin rows, the daemon face's and console cage's log (each stream read on its own onto the one screen line, the line not yet ended replayed at the final handover), chell's row counter (a cursor save and restore read where they stand, wraps as an autowrapping terminal makes them) and widths, porter's boot rows and a stopped berth's last words (read from the engine's frames in order, each stream decoded whole), chili's widths, and ARGUS's readings, script and TD screens, trek bridge and console stream all use it. brasa no longer exports `ansi_strip`, and ARGUS's `answerModel` no longer exports `ansi_strip` (take menu's). A listing look (`ListingLook`, `@fnndsc/fond`) now measures its own coloured names (`name_width`), so fond reads no escape itself. A colour set on one line of the ARGUS console now goes on into the next, as on a terminal. `npm run lint:seam` refuses an escape pattern outside menu's grammar, and an inline comment cannot excuse one.

- 17ca76b: The mise shell's line grammar, word rule and shared vocabularies have one owner, `@fnndsc/menu`.

  `@fnndsc/menu` exports the line grammar (`line_scan`, `quoteOpen_find`, `backslash_escapesNext`, `commandList_parse`, `line_commands`, `options_bind`, with `LinePiece`, `OpenQuote`, `LineOperator`, `ListCommand`, `ListCondition`, `OptionShape`, `BoundOptions`); brasa's engine, chell's history, ARGUS's run line and `stratusLine_acts` all read lines by it. `stratusLine_acts` now asks whether any command of a compound line (`;`, `&&`, `||`, `|`) acts, binds option values as the engine does (`--compute --plan` gives `--compute` the value `--plan`; `--` ends the options), and `STRATUS_VALUE_OPTIONS` names the value options of `chris deploy` and `play`. The options whose value is a secret are menu's (`SECRET_LONG_OPTIONS`, `PASSWORD_VERBS`, `secretOptions_list`); brasa marks those declarations `secret: true`, chell's history redacts by the list (now `auth -p` too) and the argv guard reads it. The DAG node statuses that are live and settled (`DAG_LIVE_STATUSES`, `DAG_SETTLED_STATUSES`, `dagStatus_isLive`, `dagStatus_isSettled`), the feed-path grammar (`feedId_parse`, `feedRef_parse`, `feedPath_isData`, `feedProc_path`, `feedData_path`) and stratus's field grammar (`VM_NAME`, `CLUSTER_NAME`, `USER_NAME`, `EMAIL`, `GROUP_NAME`, `HOST_NAME`, `SSH_USER_WORD`, `SSH_KEY_LINE`, `BERTH_CPUS`, `BERTH_MEMORY`, `sshUser_isAdmissible`) are menu's too.

  Breaking: brasa no longer exports `semicolonParser` or its quoting module (use menu's `commandList_parse` and quoting), `word_quote`, `aclTarget_resolve`, `xattrTarget_resolve` or `feedId_parse` (use menu's `feedRef_parse`); a word brasa writes back (echo, `command`, grep's host line, a diagram's argument) is bare by menu's `word_write`, so `%1`, `@x` and `-rf` are now quoted and `a=b` is bare. stratus no longer exports `VM_NAME` or `CLUSTER_NAME`, and its `options_read` stops at `--`. A VM name ending in `-` (`web-`) is refused everywhere; ARGUS counts `waiting` and `registeringFiles` nodes as live, and opens a shared feed's node data under its owner's home. `USER_NAME` refuses a name beginning with `-` or `@` (a name is an operand of `chris user add`, so `--on` would read as an option); stratus and ARGUS say so. An existing CUBE account whose name begins with `@` or `-` can no longer be named by `chris user mod` or `chris passwd`. cumin's `path_extractFeedID` reads `feed_N` only under `feeds/`, in `/proc/jobs/` or bare, as menu's `feedId_parse` does, so a user folder named `feed_7` no longer counts as a feed for listing invalidation or `plugin` continue.

  Upgrade chell and brasa together: a host line's grant string (`command …`, grep's host line) now quotes a word beginning with `-`, `%` or `@` and such a `-e` value, so a chell and a remote brasa on different releases name the same line differently. The mismatch fails closed: the grant is asked again or refused, never widened.

- 51522c9: A first cluster build in READ is refused before it asks or writes anything; the password door is the same on every screen.

  `cluster build` in a READ session now refuses before its first question: nothing is accepted, no lock is kept in the tenancy and no account is asked for (a build already running is still followed). The page's own password control for raising a session, in its own words, now stands on the script screen, the TD controller and the console as it did on the VM controller; a hidden question from the session never takes its form, and a `stratus oci manage` relayed from a shell elsewhere is refused with a note instead of asking here. `chris deploy … --plan` and `play … --status` no longer count as acting, and lines are read by the engine's own word splitting, quotes and all (`STRATUS_READ_FORMS`, `stratusActingVerb_find`). The host-settings-only `vm build` question carries its own purpose (`stratus.vm.build.host`, nothing bills), and `rm -i` asks as a removal (`fs.rm`), so a screen draws it as destroying. `stratusPrompt_get` is now `promptEffect_get`.

  Second review: in READ a `cluster build` on a build already running only watches it (no account asked or kept, no billing recorded, nothing started or resumed). A desktop loaded or a view replayed by a relayed line stays relayed, and a relayed `stratus oci manage` refusal reaches the shell as a failure. With the terminal console and no takeover, the door stands on a sheet over the stage, the console drawer opened. `play … --dry-run` stands in READ like `--status`.

  Third review: the question sheet over the stage has one owner, so a question it displaces is settled as cancelled, never left waiting; and a relayed line's status comes from its run (a refused MANAGE stops a desktop's replay there and fails the load), never from matching its words.

- 4f6862c: SHARE offers the CUBE groups you belong to, read from `id`, and never the group named after you that `id` only projects.

  ARGUS read the groups to offer by running `cat /etc/group` and parsing its text. It now runs `id` and reads its model through `posixIdentityModelSchema`; text alone, or a model that fails the schema, offers no group. `id`'s model gains `memberships`, the CUBE groups alone, beside the printed `groups` list, which still starts with the projected primary group. A real CUBE group that happens to bear your name is offered; with no memberships, SHARE offers EVERYONE and a name to type.

- 3a2e8fe: The script screen and the VM and TD controllers draw and send as before, each split by what its parts own.

  The script screen keeps its lane, its reading and its frame; its network, VM, ChRIS and users seats, its pricing, its library, its strip and log, its commits and its edits are owners of their own, each reaching the screen through one face of live reads and the screen's own acts. The VM controller's MACHINES, NEW, SERVICES, profiles, CHRIS deploy, accounts, passwords, SIZE with its build, and TEARDOWN are owners the same way, each run holding its own question and answer. The TD controller's SIZE, TEARDOWN, OVERVIEW and BUILD leave its screen. The script screen's and the VM controller's hosts share one host (`app/screenHost.ts`); a takeover's element maker, its blocks and the reading of an answer's model are one each. Tests pin VM pricing scoped to the machine shown, BUILD without the lock, each run's question and answer, and PULL, SAVE then LIBRARY.

- 06af0d7: Internal: what the page and the porter say of the LCARS beeps matches what ships.

  The four LCARS beeps (`public/sounds/*.mp3`) are kept in the repository and ship in argus by the operator's decision, with the right to redistribute them recorded; the page's comments and `sounds:import` no longer say they are gitignored or forbidden. porter's `PORTER_SOUNDS_DIR` is described as a deployment's own sounds kept outside the install.

- 4f6862c: The password field that raises a READ session answers only ARGUS's own question, never one the session sends.

  The VM screen drew its door (YOUR PASSWORD, TO …) for any hidden question whose words began `MANAGE · your password, for:`, so a session could ask for the password in the door's own dress. The question ARGUS asks to raise a session is now marked where it is made (`raiseAsk_make`), and the mark travels with that question while it is held for a screen that is away and stands again; a question from the session, whatever its words, purpose or subject, is a plain hidden question. The TD controller now carries a question's purpose and subject through to its strip.

- c72bd18: Internal: code that nothing called is gone, and nothing anyone runs behaves differently.

  fond no longer exports `placed_isOwn`, which no package used. The rest was never reachable from outside its own package: cumin's job monitor and activity class, chell's old `chell.ts` barrel, salsa's second PACS result decoder, brasa's wildcard shim and the wildcard expanders only its tests called, stratus's per-command `*_run` wrappers (its tests now declare the command and run it the way the shell does), and options and hooks no caller set. A porter launcher start checks a cohort with one function, and a followed start still refuses a bad one with 400 before its stream begins.

- aa0f895: What stratus and ARGUS read is read whole before it is acted on, and nothing unread is said as nothing.

  stratus: a VM's keep is refused unless its deploy record and declaration read by every field adoption uses (a list or a bare object no longer passes), naming the field, and its declaration must read by the rules its `spec.yaml` is read by (the refusal names the field and a fixed reason, never the value); a teardown stops when the VM's keep does not read whole, never taking this host's lock in its place; a kept record is read by the fields its store uses (a VM's lock and ChRIS too) and must name itself (`KeptFolders` and `SpecStore` take the record's schema), and a declaration over one that does not read is refused before its spec is replaced; kept documents keep the fields they were not read for through a read and a merge; a Red Hat cluster list or GoDaddy record list is refused before anything is changed unless every row it cannot use provably names another, names compared in any case, and a Red Hat list with a row that does not read at all makes nothing, its pull secret never asked; a Red Hat refusal is worded by its reason alone, never the rest of the answer; a smoke verdict's null timing reads; a kept verify that does not read is said as kept and unreadable, not as none; and the Kubernetes and Resource Manager JSON answers are parsed by name, refused without quoting.

  menu and ARGUS: an ACL block reads only with its users, groups and public access (`fsAclBlockSchema`), and a feed or a file whose access does not read shows ACCESS UNREAD, never shared with nobody, both read by one reader; a listing carries whether it is fresh, what was unread and what was left out, and a listing of which nothing reads no longer hides the next; a showpiece reads only with its program (`gamesShowSchema`, `GamesShow`), and only what read is shown.

- Updated dependencies [d2e88bb]
- Updated dependencies [4f6862c]
- Updated dependencies [4f6862c]
- Updated dependencies [616b812]
- Updated dependencies [6401a32]
- Updated dependencies [1fae4d9]
- Updated dependencies [8eed0e8]
- Updated dependencies [cb3de69]
- Updated dependencies [139ec23]
- Updated dependencies [bc7547c]
- Updated dependencies [2691e29]
- Updated dependencies [fe49411]
- Updated dependencies [569270b]
- Updated dependencies [26419a8]
- Updated dependencies [2f75ae6]
- Updated dependencies [346dc21]
- Updated dependencies [17ca76b]
- Updated dependencies [9b74e1e]
- Updated dependencies [51522c9]
- Updated dependencies [4f6862c]
- Updated dependencies [d280b00]
- Updated dependencies [c72bd18]
- Updated dependencies [4ea7c28]
- Updated dependencies [aa0f895]
  - @fnndsc/menu@0.42.0
  - bsd-trek@0.4.2

## 0.59.2

### Patch Changes

- eb10e44: Leaving a machine's or a script's screen gives the browser tab its own title back, and it stays.

  A screen left with Esc while a read was still in flight was drawn once more when the read answered, and that drawing retitled the tab with the machine's condition (`BUILT · store`) though the page stood again. A screen that has been left no longer writes the tab's title.

## 0.59.1

### Patch Changes

- 3a07aad: Every gather in the PACS pane names its level: GATHER ALL, GATHER PATIENT, GATHER STUDY, GATHER SERIES.

  The frame's set gather read `GATHER 11` beside a row's `GATHER`, which read as two different gathers; it now reads GATHER ALL (GATHER ALL SHOWN under a filter) and keeps the count on its title, as PULL ALL does. A series row's gather reads GATHER SERIES, a study row's GATHER STUDY, and a patient row is offered GATHER PATIENT, which gathers every series of theirs the cohort can name and says in one note what it took and what it could not.

## 0.59.0

### Minor Changes

- bb876e6: Folders in the file browser offer DOWNLOAD, and each PACS pull names its level: ALL, PATIENT, STUDY or SERIES.

  DOWNLOAD on a folder runs the kernel's `download "<folder>" .` in the console, which archives the tree through the zip pipeline and hands the browser one file; `file download` with a folder indicated does the same. A projection's folder (/proc, /net) is not offered it. In the PACS pane the frame's set pull read `PULL 11` beside a row's bare `PULL`, which read as two different pulls; it reads PULL ALL (PULL ALL SHOWN under a filter) with the count on its title, a series row's reads PULL SERIES, and a patient row is offered PULL PATIENT, one `pull` over every study of theirs.

### Patch Changes

- f59ee5c: The CLOUD tile always answers: a busy console shows the press as queued, and a berth door says why it has no cloud.

  A line a control presses while another runs (or before the session's first prompt) used to wait with no echo, so a tile could look dead; it now stands in the transcript as `queued` and runs in place. On a porter that starts berths, `stratus oci` moved the cookie to a cloud session the porter then refused, dropping the person on a failed greet without their ChRIS session; the porter now refuses the switch first, by name, and leaves the cookie alone.

## 0.58.4

### Patch Changes

- dc6d0f9: An ended PACS pull row is drawn as a fault with its own PULL, and no row stays QUEUED once its pull ends. `NOT RECEIVED`, `STOPPED AT 12/40`, `TIMED OUT AT 12/40` and `✗ ERROR` read in the alert hue with a PULL at the end of the row that pulls that series again; `? UNCONFIRMED 12/40` keeps its own hue, since its files may still be arriving. Every PULL the pane sends is followed to the end of its joblet: a pull refused at its start, failed, or stopped before it reported on a series settles that series as `NOT RECEIVED` with the pull's own error as the reason. Every PULL quotes its paths, so a series whose name holds a space, a quote or a `$` is pulled as named, and each press's line joins the console's history.
- 3aa9d0e: A berth login is no longer refused while the berth is alive and still warming up.

  A daemon session listens and writes its berth file once it has connected to CUBE and listed `/bin`; the person's feeds, `/PUBLIC`, `/SHARED`, the groups and the PACS query index warm with it already answering, and Engine Ready is said when the last of them settles. While they run, every prompt context names them (`warmupPending`): chell's prompt says `[warming: public queries]` and ARGUS's status strip `WARMING PUBLIC QUERIES`. The berth launcher waits for the berth file as long as the container runs and its log moves, refusing a berth that stopped (with its last lines), one whose log wrote nothing for 90 s, or one still starting after 240 s; a login while a berth runs with no berth file yet joins that wait instead of being refused with `no berth file yet`.

  porter's login page shows a berth's own boot rows as it boots: the launcher follows the berth's log once, for its wait and for the page, and relays each line to porter (a start asked with `?follow=lines` is answered as NDJSON, the lines then the answer); the attach token is taken out by the launcher and again by porter, which settles an open `[PENDING]` row in place as it does for a session beside it. A launcher from before answers plainly and is read as before.

- Updated dependencies [3aa9d0e]
- Updated dependencies [a1a900b]
  - @fnndsc/menu@0.41.2

## 0.58.3

### Patch Changes

- e2806c4: An image that fails to load says why in plain words, never as the porter's JSON. It reads `THE SESSION CLOSED THE CONNECTION BEFORE IT ANSWERED (OTHER SIDE CLOSED)`, `THE FILE DID NOT ARRIVE FROM CUBE: <CAUSE>`, or, for a file whose body broke off, `THE FILE STOPPED ARRIVING PART WAY (1.2 MB OF 3.0 MB)`. `COULD NOT BE DECODED` is said only for a file that came whole.

## 0.58.2

### Patch Changes

- b13d2ad: A slow DICOM view can be stopped from its own image frame, and what has arrived stays on screen. A STOP capsule stands in the field's own working notice, under its track, only while the frame is OPENING or LOADING; the frame's rail carries the same block, and Esc does the same when the frame is the focused pane. Stopped while loading, no further slice is fetched, the requests on the wire are aborted, the stack shows the slices on hand, the bar reads `STOPPED AT 37 OF 120` beside the slice, and a note in the field's corner says the same with LOAD REST, which fetches only the rest. MPR, 3D and SLAB fetch their slices through the same loop (eight at a time, each asked again before it counts as refused), so the same stop reaches them and LOAD REST builds the layout that was waiting. Stopped while opening, the frame's line is cancelled in the session and the field says `STOPPED` with OPEN AGAIN. Of several opens asked of one frame only the latest shows, which ends the `renderViewport` error a superseded open left in the console. A stopped frame is not a refusal: no red, no REFUSED count, no RETRY. A frame that closes aborts its requests on the wire.

## 0.58.1

### Patch Changes

- a8c6371: A PACS series whose pull ended without its files says so, with the reason, and can be pulled again. The row reads `NOT RECEIVED` when none of its files came, `STOPPED AT 12/40` or `TIMED OUT AT 12/40` when they began and ended early, `? UNCONFIRMED 12/40` when the watch lost sight of it, and `✗ ERROR` for a failure; the reason is the badge's title and one line in the console. A bar moves only for a pull that is queued or running, PULL and the PULL count take the series again, and a series its pull ended without a word on is settled as not received.

## 0.58.0

### Minor Changes

- 6223aeb: A ChRIS's settings show BERTHS, BERTH CPU and BERTH MEMORY, edited in place like PORTER. The CHRIS and SPEC bands say how many berths the machine holds. porter reads the berth capacity rule from menu. The CHRIS band adds the count at the line's limits once they differ from what runs. porter counts the host's memory in whole GiB.
- fe455c9: ITS USERS shows each person's HOST ACCESS: a berth running or a home kept, or none. A running berth shows its CPU and memory (`running · 3% · 210 MiB / 2 GiB`). The column shows a dash when there is nothing to show: one quiet line under the listing says `berths are off` for a porter that starts none, or why the berths were not read. The old line that host access is the next step now says that starting a berth, stopping it and removing a person's home are not controls here yet.

### Patch Changes

- Updated dependencies [6223aeb]
- Updated dependencies [fe455c9]
  - @fnndsc/menu@0.41.0

## 0.57.0

### Minor Changes

- 787d474: ChRIS settings are a listing you edit in place, and a user's password is set in that user's own row. On CHRIS, COMPUTE, HOST and PORTER are rows of FIELD · SET TO · RUNS: a press edits the value where it stands, a value the engine would refuse is marked and never kept, and a row that differs from what runs is marked. In ITS USERS a row's editor takes NEW PASSWORD and RETYPE (masked, matched as typed) or GENERATE (shown once), and one SET PASSWORD button sets it: no question for an ordinary account, one in the row for `chris` because CUBE restarts. The screen answers the engine's hidden questions itself, so the password never reaches a command line, the log or the strip; the receipt stands in the row. APPLY now carries email and groups only. When nothing differs from what runs, CHRIS, SPEC and SERVICES say so in one quiet line instead of a change block; CHRIS keeps a small REPLAY there that still asks before it restarts anything.

## 0.56.0

### Minor Changes

- 0f87832: A machine's controls offer only what can be done, and its ChRIS's profiles and users are listings you edit in place. On a machine that stands the disk and data sliders and boxes start at what runs (ONLY GROWS) and the OS is fixed; ADD SERVICE offers only kinds and ports that can be added and says what it still needs (22 is SSH, a port open already, a name or key it cannot take). CHRIS lists every profile stratus knows with what it puts up and what it needs: MINIMAL can be chosen, COMPLETE is shown as not built yet. ITS USERS lists CUBE's accounts with their UID, GID, groups and email (the password never shown); a new user is a new row, groups are chosen from the ones CUBE holds, and every edit collects into one change block whose APPLY runs each in turn, the engine asking each. `chris user add` takes `--groups`, the new `chris user mod` changes an account's email or groups, and `chris status` reads each account's id and groups. A change only the engine refuses is listed with its reason and left out while the act carries the rest; a button that cannot be pressed is not drawn, and the note under one stands only while it can be pressed.

### Patch Changes

- Updated dependencies [0f87832]
  - @fnndsc/menu@0.40.0

## 0.55.0

### Minor Changes

- 6a19a95: A machine's seats are one column: each lever is slid or typed in step, and one change block lists the changes and BUILD. SPEC's rows are a label, a slider the width of the pane, a number box in step with it (its range and step said, arrow keys stepping), what runs, and the lever's own share of the cost when it differs; under them a line a change, the month as it runs against as offered, and an ordinary BUILD naming the change or counting them. SERVICES and CHRIS list their changes the same way, their act buttons of ordinary size. An edited script line no longer says "unchanged" under it.

## 0.54.0

### Minor Changes

- 8f565de: A machine's seats are SPEC, SERVICES and CHRIS: ports and public SSH as services, a ChRIS with its accounts in one pane. SERVICES opens and closes ports with one BUILD, and public SSH for an administrative Linux user (`vm new --ssh <port> --ssh-user ops --ssh-key-file <key.pub>`, key-only, with sudo; `--ssh off` keeps the user and key), set up on the machine over the bastion by a new host step that also admits the declared ports in the machine's own firewall. CHRIS draws the line beside what runs, what a replay does, RUN and its accounts; the VM LOG is shut to its newest line until pressed; SPEC's levers take the width while a build runs. Declaring a VM again no longer marks its ChRIS changed, a replay with no recorded versions says what it does, and the tenancy's vault keeps the newer deploy record.

### Patch Changes

- Updated dependencies [8f565de]
  - @fnndsc/menu@0.39.0

## 0.53.1

### Patch Changes

- 85d39a2: A machine's build speaks alone once pressed, from its first second, and asks its question in plain words. While a build runs the offer above BUILD is gone, and it returns afterwards only if something is still to build. The run box appears the instant the build is confirmed with PREPARE under way (writing the declaration, keeping it, readying the stacks), and carries no hint lines. The question reads as the act ("Resize store's boot disk 100 → 150 GB? Grown online, no reboot. $39.95 → $42.08 a month.") with buttons that say what each answer does: YES · RESIZE and NO · BUILD NOTHING.

## 0.53.0

### Minor Changes

- c40bbf2: The VM screens show one header band, the machines as a listing, SIZE as one pane, and a build as one visible run. The header no longer repeats the body: it names the machine, its condition, the mode, its cost now, what runs and the lock. MACHINES lists every machine with its columns and opens one on a press; the legends and the MACHINE seat are gone. SIZE puts each lever's share of the cost beside it, the whole change under them, and a BUILD that names the change and its price. A build draws its steps (plan data, plan machine, the question, apply, grow) with the time so far and its outcome, follows its task without a press, and logs to the VM LOG alone; the password that raises a READ session is asked in plain words. vm build asks plainly and once: the change, whether it reboots or grows online, the bill before and after a month, and that a NO builds nothing; the log keeps the answer, not the question again. stratus passes on only what a Resource Manager job does, never Terraform's set-up, and an empty job log no longer prints undefined.

## 0.52.1

### Patch Changes

- Updated dependencies [de5a6bf]
  - @fnndsc/menu@0.38.0

## 0.52.0

### Minor Changes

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
- 3636084: A new cluster's commit is BUILD, which asks first what it makes; KILL asks in place; network seats show what stands.

  The TD controller's new-cluster pill is BUILD, its build asking first, in place, everything it makes before it bills; the compartment's counts say when they were read; KILL arms on its first press and says what stopping part way leaves; TEARDOWN says what it stops billing. On the script screen a network's seat shows what stands (its CIDR as built, its stack, its bastion, read from the tenancy), and a declaration's change is said as the line's own.

- a00da3e: A machine's CHRIS, USERS, MACHINE and TEARDOWN seats show what runs, read from it, beside what is declared.

  CHRIS shows what runs of the ChRIS (CUBE's answer and the admin's sign-in, porter's sessions and version, its accounts, with when) and what a deploy would do (the changes, the restarts, the sessions a porter restart ends). USERS shows CUBE's own accounts beside the script's lines. MACHINE says what runs apart from what is declared, where the declaration is kept, and the instance's id. TEARDOWN's guard says what each undoing stops billing and what keeps billing.

- 2285cce: What a VM runs is read whole from the tenancy: its open ports, its data's backups and its OS, beside its sizes. `vm status` and the row's `stands` carry `open`, `backup` and `os`; a build line and BUILD WOULD compare each with what is declared; SIZE draws RUNS beside the ports, backups and OS, MACHINE's OPEN is what the security group opens, and TEARDOWN's blocks say whether each part stands as the tenancy answered, with when.
- 287e4c7: A machine's SIZE shows what runs beside each lever and what BUILD would do, and BUILD is its one commit.

  On the VM controller SIZE renders what the tenancy runs beside each lever, read from the cloud with when, and opens on the levers with BUILD under them; DECLARE is not offered there (it stays on the script screen). BUILD WOULD says each change against what runs and what it means (a reboot, an online grow, a refusal), the cost column prices what runs beside the offer with the change a month, and after a build the note is the receipt, read back from the tenancy. + NEW offers its levers and price before anything is sent, and its BUILD writes the script, declares and builds.

### Patch Changes

- a41fd9b: The fake cloud answers what the walks need, and two render faults are fixed. The fake keeps when its price list was read, answers a cluster's volumes (none), and seeds a found cluster for adoption with `STRATUS_FAKE_FOUND=<name>`. VERIFY's stamp says its seconds, so a run again in the same minute shows it moved.
- 7ad165e: A new ChRIS account and a first ChRIS deploy ask first, and a machine build answered on its screen reads running. ADD says before the press when no ChRIS stands to add to; unsaved script edits are kept when the screen is left; a torn-down cluster's build count reads as history, and a teardown says what it has not counted instead of calling it standing.
- 77aae9e: A started billing step never reads as planned, and an answered question follows its task. A cluster stopped part way through its billing step reads PARTLY BUILT and billing; the machine's question says what STOP leaves billing; a line edited since its standing was read says so; the TD teardown blocks say which are counted and when; a lock line says what it writes.
- e3e58dd: A cluster build resumed after a kill asks before it builds on. Leaving a screen with a question standing keeps the question for its return, and a new user's line is saved before its account is made.
- 0e620ff: USERS' ADD asks in place before it makes the account. The first press says what it makes and where ("jennings (jennings@example.org) is made on cube.chrisproject.org now"; stratus has no verb to remove one); ADD · MAKE IT sends the line, KEEP AS IS backs out. Lifting a lock stays one press: it is reversible, and the teardown after it asks.
- bc61701: A user line reads done once CUBE holds its account, and ADD on a machine's USERS seat names that machine. Walked on the store: an account added from the seat had its line sent with no `--on` when the seat held no line yet, leaving the kernel to pick the ChRIS; and the seat stayed READY after CUBE held the account, since the host's records cannot say. The line now names the machine on screen, and its seat reads done, with when, once CUBE's accounts read back hold it. A network torn down says that none stands, its range as history, never the range it was built with as if it stood.
- ecb4a20: A machine opened from its record, its script not written yet, wears its lines' states on the VM controller's seats.
- Updated dependencies [a00da3e]
- Updated dependencies [6566de4]
- Updated dependencies [3636084]
- Updated dependencies [f6424bc]
- Updated dependencies [2f4f3b3]
- Updated dependencies [7ad165e]
- Updated dependencies [38474eb]
- Updated dependencies [13842b6]
- Updated dependencies [4e2ce55]
- Updated dependencies [e20fe22]
- Updated dependencies [ecb4a20]
- Updated dependencies [2285cce]
  - @fnndsc/menu@0.37.0

## 0.51.0

### Minor Changes

- 352794c: A machine's SIZE seat now builds too: DECLARE saves the size, BUILD applies it, and an unbuilt size says so.

  On the VM controller and the script screen, a `vm new` or `net new` line holds the build line right after it of the same name as one seat. The seat shows both lines and two pills: DECLARE (the declaration alone, which builds nothing) and BUILD in the billing tone (the declaration as shown, then the build, whose plan, cost and question still come first; the password is asked before either line when the session must be raised; a refused declaration builds nothing). The separate BUILD seat is gone wherever the build follows its declaration. A size declared and not built wears DECLARED · NOT BUILT at the top of COST · AS SIZED with what a build would change (`disk 50 → 180`) and that BUILD applies it. The price beside the sliders follows them within a tenth of a second, a late answer to an older move never overwrites a newer one, and the column names when the session read the price list. On the VM controller a slider's edit is written to the script before the line it changed is sent, so what was declared reads done.

### Patch Changes

- Updated dependencies [352794c]
  - @fnndsc/menu@0.36.0

## 0.50.0

### Minor Changes

- 2c02bd2: The VM pane shows a machine built from any session or host whole, with every seat. Its records and key are read from the tenancy. Only one the tenancy keeps no key for, or one made outside stratus, is limited to its facts and teardown. SIZE says it resizes, and BUILD's question warns when the machine will reboot.

### Patch Changes

- 274ef4c: The VM controller opens on every machine the tenancy runs, with + NEW, and a machine opens on what it is.

  `vm` and the tile's door land on MACHINES: one row per VM with what it is doing, its address, size and what runs on it, each opening that machine, and + NEW MACHINE beside them. A machine opens on MACHINE, its facts, before its lines. A VM this session can only see (found, or taken over, its SSH key kept by the session that built it) stands with MACHINE and TEARDOWN alone, and no act on it writes a script.

- 28a2e89: A VM's TEARDOWN seat draws its steps as blocks that go and turn gold, and a found machine says what runs on it.

  The machine's block lights while it goes and turns gold with the time once gone, the data's says STAYS on a default teardown; they move as the kernel's event comes, without asking. A found VM shows the ChRIS its instance's tag names, and SIZE no longer calls a script read from a machine's record edited.

- Updated dependencies [2c02bd2]
- Updated dependencies [28a2e89]
- Updated dependencies [274ef4c]
  - @fnndsc/menu@0.35.0

## 0.49.7

### Patch Changes

- 3e54496: The VIRTUAL MACHINES tile lists every VM the tenancy runs; one this session keeps no record of reads FOUND.

  The tile read only this host's records, so a VM built from another session showed NONE. It now shows what `vm status` lists from the tenancy: a found VM as `FOUND · RUNNING` with its address, and the VM controller sizes a found VM's script from the cloud.

- Updated dependencies [3e54496]
  - @fnndsc/menu@0.34.3

## 0.49.6

### Patch Changes

- cddd8ba: On a takeover, the gutter goes away on the press already shown and the head rolls away on the brand, as the page's do.

  The page's gutter has always gone off stage on a press on the domain already shown, and its header on a second press on the first panel; the TD controller, the VM controller and the script screen kept their gutter of views and their head fixed. Now the same press on the view shown sends the gutter away, a press on the brand block rolls the head off the top with the stage flowing up, a strip at each edge or Esc brings them back one layer at a time (gutter, then head), and Esc leaves the screen only once both are back.

## 0.49.5

### Patch Changes

- 1127015: A ChRIS session and a stratus session each keep their own theme: ChRIS starts in MEDICAL, the cloud in LOWER DECKS.

  The theme was one choice per browser, so the cloud's screens came up in whatever the ChRIS session had chosen, and the other way round. The page now paints the session's own theme once the backend has answered, remembers a press under that session's key only, and starts each session in its own look when nothing was chosen.

## 0.49.4

### Patch Changes

- 4089a9b: The TEARDOWN seat draws each removal as a block: red while it stands, lit while it goes, gold once gone.

  The seat's WHAT GOES list is now the kernel's seven teardown steps in the order they run, drawn as the BUILD strip's blocks: STANDS in red, GOING lit, GONE with the time, NOTHING when there was nothing of it to remove, FAILED with why. A teardown that stopped part way reads PARTLY TORN, the seat says STOPPED PART WAY and where TEAR DOWN resumes, and the OPENSHIFT tile's row says so too.

- Updated dependencies [4089a9b]
  - @fnndsc/menu@0.34.2

## 0.49.3

### Patch Changes

- bf7b94d: The TEARDOWN seat shows the teardown running, its log as it streams, and TORN DOWN when it ends.

  The operator pressed TEAR DOWN, typed the name, and the controller showed nothing for the quarter hour the destroy took: the running box, the clock, KILL and THE STEP'S LOG existed only on BUILD, and the step log never fed from a teardown line. Now the condition reads TEARING DOWN, the TEARDOWN seat carries RUNNING · TEARDOWN with SINCE moving, KILL and FOLLOW (`wait <name>-teardown`), and THE STEP'S LOG with the task's lines as they arrive; when it ends the log says `<name>: torn down; nothing of it bills` with a cue, the seat says TORN DOWN with when, and the cluster stays on its seat as GONE after the read drops it. The OPENSHIFT tile's row says TEARING DOWN too.

- Updated dependencies [bf7b94d]
  - @fnndsc/menu@0.34.1

## 0.49.2

### Patch Changes

- 4287745: The MANAGE password is asked in the frame, on the takeover's strip or the console's own line, never on a floating sheet.

  A sheet over the surface is no LCARS (the operator, 2026-11-02): the question now stands where the control was pressed, as the engine's own questions do, with a hidden field and STOP; the sheet and its styles are gone.

## 0.49.1

### Patch Changes

- 3c90e24: The TD controller shows READING after a line while the tenancy is searched; Escape over the password sheet closes the sheet only.

  After LIFT THE LOCK or LOCK AGAIN the daemon searches the tenancy before the lock's new state shows, which takes seconds on a real cloud; the controller now logs the read, shows READING under SINCE LAST COMMAND and on the TEARDOWN seat, instead of a dead pill. Escape with the MANAGE password sheet up was taken by the controller, which closed and left the sheet stranded over the dashboard; the sheet now takes it (NOT NOW). Where a daemon has no door, a held control says so instead of "press again".

## 0.49.0

### Minor Changes

- 1b37ae9: The VM controller: `vm` or the VIRTUAL MACHINES tile takes the display over one machine, its script written as you go.

  A pill per machine and + NEW on the gutter; the machine's lines as seats, SIZE, BUILD, CHRIS, USERS, and TEARDOWN as its own undoing; the header its facts from `vm status`, its condition, the MODE pill and the lock. A new machine is named and committed: its script is written under `/scripts/mine/` with its declaration and its build, then `vm new` is sent; a machine kept with no script gets one from its record at its first act; a CHRIS not in the script is appended by RUN. The script screen stays the library and the replay (docs/stratus.adoc, D17 revised; law a-controller-leaves-a-script).

## 0.48.2

### Patch Changes

- f85aa3e: The CLOUD tile says how the cloud session is entered now: as READ, a line that would act asking your password.

  Its about and rows no longer speak of choosing READ or MANAGE at the door (docs/stratus.adoc, D14).

## 0.48.1

### Patch Changes

- 5ebb2b5: The controller's TEAR DOWN in a READ session asks the password rather than reading REFUSED, and its guard says so.

  The kernel's refusal no longer carries the mode, so a lifted lock leaves TEAR DOWN asking first; a torn-down cluster with nothing left no longer stands as a pill in the header (docs/stratus.adoc, D14, D15).

## 0.48.0

### Minor Changes

- 1e3f235: Every stratus screen wears MODE READ or MANAGE; a control that would act asks your password once in READ; VIRTUAL MACHINES has its tile.

  A MODE pill stands beside CONDITION on the TD controller and the script screen, and `MODE READ` on the dashboard's strip. In a READ session BUILD, ADOPT, TEAR DOWN, RUN on a build or deploy line, TEARDOWN and ADD are drawn dashed and ask the person's password first on a sheet; the daemon checks it at the door they logged in by and the session is MANAGE until the page leaves. Where the daemon has no door they read REFUSED with the reason. `stratus oci` enters as READ without a question; `stratus oci manage` asks the password in the session. The halted CONDITION reads PLANNED or PARTLY BUILT, not STOPPED. VIRTUAL MACHINES follows FILES: each VM kept here with its state, the ChRIS on it or its size and what it bills an hour; a row opens the script that declares it (docs/stratus.adoc, D14, D16, D17).

### Patch Changes

- Updated dependencies [fa14453]
  - @fnndsc/menu@0.34.0

## 0.47.0

### Minor Changes

- 7eaf6d6: The script screen follows a running step and never holds it, with the session's own `wait`; a hidden word is asked on an errand bar.

  A step that runs long (`vm build`, `chris deploy`, a user add) is a task under `/proc/steps/`; its seat wears ▶, the log lands under the step, and STOP FOLLOWING in the header or LEAVE is the console's Ctrl-C, freeing the lane while the task goes on. A script opens on its running seat and follows it again; FOLLOW follows one the operator had stopped; the SCRIPTS tile reads RUNNING · VM BUILD meanwhile. A hidden word (a user's password, the admin's) is asked on the errand's own bar across the body, its field hidden and emptied as it is read, never on the strip and never kept (docs/stratus.adoc, D17).

### Patch Changes

- Updated dependencies [7eaf6d6]
  - @fnndsc/menu@0.33.1

## 0.46.0

### Minor Changes

- ecc91e9: The script screen: `scripts` in a stratus session takes the display over the library, one script's lines as its rail.

  `scripts open <path>`, OPEN on the library or a row on the new SCRIPTS tile opens a script. Each seat is a line (NET NEW, NET BUILD, VM NEW, VM BUILD, CHRIS DEPLOY, every `chris user add` line under USERS) wearing the state `play --status` read for it: not yet, ready, done or changed. A step's body is a form over its line, the line shown as it will run, RUN sending it as the operator could have typed it, the console's output under it as the proof. VM NEW's sliders take their ends and steps from `vm limits` and re-ask `vm cost` as they move, the price in the header beside what the declared VMs bill now; VM BUILD carries PROTECT and TEARDOWN (the machine, or `--all`, redder); USERS lists the user lines and ADD appends the next. A form's edit is kept as a working copy under `/scripts/mine/` by SAVE, the editor's own `touch --withContents` line. The engine's questions stand on the strip with CONTINUE and STOP; a hidden word is typed unseen. LEAVE or Esc gives the page back. Drawn in the ARGUS frame, which now lets a screen replace its views, with the TD controller's classes (docs/stratus.adoc, D17).

### Patch Changes

- Updated dependencies [ecc91e9]
  - @fnndsc/menu@0.33.0

## 0.45.0

### Minor Changes

- f6790b6: Under stratus the first tile is OPENSHIFT, and `cluster` opens the controller. The tile counts CLUSTERS, and `domain` no longer opens anything.

### Patch Changes

- Updated dependencies [f6790b6]
  - @fnndsc/menu@0.32.0

## 0.44.0

### Minor Changes

- ac966ce: Markdown and AsciiDoc render as their page in the Viewer pane and behind RENDERED; opened source shows in colour.

  A file opened to read shows its source coloured; a Markdown or AsciiDoc document's header carries RENDERED (SOURCE returns). The editor colours AsciiDoc too. Rendering is sanitized and kept inside its pane: no script, links off the page open a new tab, images are named rather than fetched. The renderers load only at the first document.

## 0.43.0

### Minor Changes

- 605879e: Entering cloud management asks READ or MANAGE at the door, on the dashboard and in the console alike; the `--spend` flag is gone.

  Whether a stratus session may act on the tenancy (build, tear down, spend) is fixed when porter starts it, and it used to be asked for with `stratus oci --spend`: a flag no control on the surface could reach, and a word nobody would know to type. Now bare `stratus oci` asks on a sheet, the way trek asks its settings before the first turn: READ (look only; nothing outside this host changes) or MANAGE (act as well, each act after its own lock and the name typed back), with NOT NOW. `stratus oci read` and `stratus oci manage` answer in words. The ChRIS dashboard gains a CLOUD tile where the page came through a porter; it runs the same line, so the question is one question pressed or typed. `--spend` and `--read` are refused by name.

## 0.42.0

### Minor Changes

- 9a58e99: The TD controller and the dashboard say Trusted Domain, and show a found one as the cloud says it.

  DOMAINS is now TRUSTED DOMAINS on the tile, the controller's header, its stage, its log and its command labels. The tile counts the Trusted Domains that stand and, apart, those with nothing left of them (`1 GONE`); a found domain's row carries its condition.

  On the controller a found Trusted Domain shows its address, its spec and its steps as far as the cloud attests them, with ADOPT first on OVERVIEW. One with nothing left but its tag reads FOUND · NOTHING LEFT, says what is left (its compartment and what it holds, its stack), has no lock, and offers REMOVE WHAT IS LEFT on OVERVIEW and TEARDOWN. The TEARDOWN view lists what a teardown now also removes: the stack itself, and the domain's own compartment with its image bucket.

### Patch Changes

- Updated dependencies [4cda616]
  - bsd-trek@0.4.1

## 0.41.1

### Patch Changes

- 90c17b3: The stratus dashboard paints DOMAINS without waiting on `capacity`. A paint waits a moment, shows CAPACITY as READING, and paints again when the answer lands; one `capacity` is on its way at a time.

## 0.41.0

### Minor Changes

- 6323634: The CAPACITY tile opens a pane: what the region has free, one block per family, a row per limit and zone (#1284). `capacity pane [<family>]` types the same, and the TD controller's SIZE now asks for its sizing when NEW opens on it instead of waiting forever.

### Patch Changes

- 4568c64: The DOMAINS tile and the TD controller show every domain the tenancy holds, not only the session's folder (#1286). One not adopted reads FOUND · NOT ADOPTED, its OVERVIEW note carries ADOPT, and PLAN, VERIFY, BUILD and TEAR DOWN read REFUSED on it until it is adopted.
- 24c7433: The TD controller and trek's bridge are drawn in the ARGUS frame: the same gutter, elbows, bands and strips as the page. Each had drawn a frame of its own, a hundred pixels wider in the gutter, with its head and body elbows touching and its body opening on bare text; now one frame (`features/takeover/frame.ts`) serves every screen that takes over, built on argus.css's own rules so the two cannot drift again (#1285).
- Updated dependencies [4568c64]
  - @fnndsc/menu@0.31.1

## 0.40.0

### Minor Changes

- 0efbb7c: A PULL in ARGUS runs in the background: the console and every other press stay yours while a retrieve goes on. The press sends `pull … &`; the badges follow it as before, each running joblet is a row on the LANE instrument with a STOP that types `kill %N`, the console prints when one starts, ends or waits for an answer, and RESTART names the joblets it would end (#1273).

  A joblet relays its progress, and any model it answers with, to the surface it came from; its task carries its progress. The heartbeat's lane lists the running joblets, calypso answers `GET /joblets` (token-gated), and a porter login that finds a session on older code keeps it, rather than restart it, while joblets run.

### Patch Changes

- Updated dependencies [41769da]
- Updated dependencies [0efbb7c]
- Updated dependencies [b8bc519]
  - @fnndsc/menu@0.31.0

## 0.39.2

### Patch Changes

- f8b07e0: A backslash inside single quotes is now just a backslash, as in any POSIX shell (#1258). `grep '\.mgz$'`, `find … -name '*\.nii'` and `printf '%s\n' a` reach their command with the backslash they were written with; before, the line dropped it, so a pattern meant "any character" where it said a dot.

  Quoting follows POSIX throughout: inside single quotes every character is literal; inside double quotes a backslash escapes only `$`, `` ` ``, `"`, `\` and newline (`"a\"b"` and `"\$HOME"` work as before) and stays before anything else (`"a\b"` keeps it); outside quotes it escapes the next character. The word parser and the `;`, `|`, `>` and `$( … )` splitters read one rule (`lib/quoting.ts`), so none of them splits a line its words read otherwise. A line that relied on `\'` inside single quotes, such as `'it\'s'`, now closes the quote there; write `"it's"` or `'it'\''s'`.

  ARGUS quotes the lines it writes (an EDIT save, a cohort's `gather add`, a tag) the same way: single quotes, with a single quote written `'\''`. Its old quoting doubled every backslash and wrote `\'`, which under these rules doubled a backslash on every save and refused text with an apostrophe.

## 0.39.1

### Patch Changes

- 7b0cc57: The cohort band redraws when `gather process` or `pull --new-feed` changes the cohort, typed anywhere (#1252). Both commands changed the cohort (its feed, where its series landed) but answered only with their run or the feed they made, so a surface showing the cohort did not learn of it.

  Each line still answers with its own result, so `R=$(gather process …)` holds the run and `F=$(pull --new-feed …)` the feed, as before. The cohort goes out on the session bus as well, and ARGUS's ChRIS routes adopt a `gather.cohort` arriving there the way they adopt one a line answers with.

## 0.39.0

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

- 60c3017: Typing a domain's name opens the TD controller from the first paint, before the controller has read the domains.

  The DOMAINS tile's read now tells the language the domains' names, so a freshly opened stratus session claims `domain quay` at once.

- 68d496d: Pressing the DOMAINS tile now opens the TD controller, and an adopted domain shows the ChRIS steps it already did.

  Before, the tile opened the files listing, so the controller could only be reached by typing `domain`. An adopted domain read as unfinished because adoption carried only the machine's steps. Adopting a domain again catches it up from its checkout.

- Updated dependencies [fd1711f]
- Updated dependencies [4bc9d87]
- Updated dependencies [02c20bf]
- Updated dependencies [55e2041]
  - @fnndsc/menu@0.30.0

## 0.38.0

### Minor Changes

- e1d052d: ARGUS shows the kernel's cohort instead of keeping its own copy. Its GATHER, REMOVE, CLEAR, name and CREATE FEED presses send `gather add|remove|clear|name|feed`, and the band and the GATHER pane redraw from the `gather.cohort` model those verbs answer with, including a line typed at any chell on the session. ARGUS no longer writes `~/gather/current.json`.

  The kernel now fills in what the surface used to supply. `gather add` on a PACS path takes the series' description, modality, file count, patient and study from the query answer the path names (from the PACS mount's cache, so at most one CUBE read per query). A gathered folder is imagery when its name or place says it is a series, by the rule ARGUS's viewer uses, which now lives in `@fnndsc/menu` as `seriesFolder_is`. `gather feed [--title T]` makes the cohort's feed: series still at the PACS are pulled first, then one feed is rooted on every member, folders included. `gather name` answers with the cohort, and so does a `pull` that noted landed folders on it.

  `PacsVfsProvider.queryResult_fetch` is public, and `vfsDispatcher.pacs` names the PACS mount. `pacsQueryModel_build` moved to `builtins/net/query.model.ts` and is still exported from `query.ts`.

- 682f713: One login reaches your cloud too: `stratus oci` switches a ChRIS session to your stratus one, and `chris` comes back. The porter starts or rejoins it on the OCI key filed under the person's ChRIS identity (`porter --creds <user> --oci <config>`, run on the host), in a home and state of its own, read-only unless `stratus oci --spend` is asked for with `spend` typed; it restarts on the same tier and is adopted after a porter restart. No one reaches another's tenancy through the door (stratus.adoc D14).
- a26fbd4: In a stratus session the TD controller takes the screen: every control sends a line, and the engine asks on its strip. `domain` opens it. A pill per domain and NEW; CONDITION, cost, build and what changed since the last command in the header; OVERVIEW, SIZE, BUILD, CLUSTER, CHRIS and TEARDOWN as views; the billing question answered by YES · BILL or NO, teardown's by the name typed back; SIZE's levers redrawing fit and cost from `domain size`, COMMIT sending `domain new`. A DOMAINS row opens it on that domain. Under 1250 px the line runs as text.
- dd0b518: A tenant is a manifest: `~/tenant.mise` builds a domain from its written spec through the install and verifies it.

  stratus ships `tenant.mise` and shows it in the session's home beside the domains; `play ~/tenant.mise --param NAME=quay` runs `domain build --through run`, `domain verify` and their claims, answering the domain's status. The session's files can now be read by `play` and a surface. In ARGUS, the TD controller's COMMIT writes the spec and then plays the tenant on BUILD.

### Patch Changes

- Updated dependencies [e1d052d]
- Updated dependencies [05ec948]
- Updated dependencies [46bc80d]
  - @fnndsc/menu@0.29.0

## 0.37.1

### Patch Changes

- 0a52833: A pipeline run answers every node it made, and a run's model says how it settled. `pipeline.scheduled` carries each node's instance, plugin, output folder and status, with the leaves nothing runs off, so `${P.instances.outputPath}` reaches every node and bare `${P}` is the nodes' ids; before, a pipeline passed as one plugin's run with the first id and an empty output path. `run.scheduled` gains `status`, CUBE's word as the run settled or `detached`. ARGUS lights a pipeline's feed as it lights a plugin's (#1208).

## 0.37.0

### Minor Changes

- 49ccdfd: The console's prompt bar draws a backend's segments, and a session over stratus wears the Trusted Domain's brand.

  The brand: the North Star in the driver's ring in the header and the tab, the mark as the splash, and the credit line "a Trusted Domain console".

  The prompt bar is drawn from the daemon's segments in the daemon's order when it sends them, a glyph by key and a colour by tone, with a long identity cut from the left and whole on hover; a ChRIS daemon's bar is unchanged. What the stratus composition owns in the page's markup carries `data-composition="stratus"` and stands only under it (docs/stratus.adoc, D11; tiles and panes follow in later slices).

- dcdc6cd: A stratus dashboard shows DOMAINS (each domain's last build step) and CAPACITY (what each zone has free).

  DOMAINS reads `domain status` and CAPACITY reads the new `capacity` command, through the wire's new `stratus.domains` and `stratus.capacity` models (menu). `capacity [<family>…]` lists, for the shape families named or those the domains' specs name, each limit their shapes draw on per zone, permitted and free; a shape now names its limit service. A domain with a step gone wrong shows in red.

### Patch Changes

- 9b0aabe: The DOMAINS tile's explanation says a domain holds its spec, state and steps. These are the words the operator approved.
- 7c65644: A stratus or null session opens with the header and console on stage around the dashboard, not zoomed alone.

  A frame-alone daemon serves on a fresh port each start, so every boot was a first visit and hid the identity and the prompt behind the landing zoom. The DASHBOARD gutter still zooms the dashboard; a ChRIS session is unchanged.

- 49501d4: The HOST lamp's title says what each tier hands the daemon. A tasks-only daemon is no longer said to run `!`.
- 14f8fc1: The DOMAINS tile now shows what each domain costs an hour, and the total across them, when the daemon priced them.
- Updated dependencies [49ccdfd]
- Updated dependencies [49501d4]
- Updated dependencies [14f8fc1]
- Updated dependencies [dcdc6cd]
  - @fnndsc/menu@0.28.0

## 0.36.2

### Patch Changes

- 4838250: The trek bridge scrolls an open question's control into view, and phasers stand barred under raised shields.

  On a short window the station column held a question's lit control below the fold, unseen: a torpedo's burst angles waited where nothing showed. The bridge now scrolls the lit control into view as the question opens. The PHASERS pill stands hollow while shields are up and its title says why, since the engine refuses to fire through them. The stacked-slider rule from the last release no longer misplaces pill-row labels.

## 0.36.1

### Patch Changes

- 7b8f772: The trek bridge's stars breathe in place in every browser, and a narrow window keeps the header's values whole.

  A `<use>` placed by x,y cannot be scaled in place (every browser scales it about the drawing's corner), so the stars slid toward the scan's corner as they breathed; every mark is now a group that carries its place, the symbol drawn about its origin. The header's three groups share the width with what moved since the last command under the mission; the left column holds the long-range scan and the chart sized to what is left, engineering in its own view; a slider's ticks thin out as the track narrows; the ship's own lines in the log carry the prompt they answered and are set apart from the engine's.

## 0.36.0

### Minor Changes

- 49f23f3: The trek bridge draws marks in place of the C's letters, and scans long range on arrival as a standing order. The short-range scan is one picture: each sector a pressable cell carrying a symbol for what it holds (a ship, a Klingon, a starbase, an inhabited system, a star, a black hole), the ship's mark turning to the course last committed and wearing a shield ring whose width and colour are the shield over its maximum (thin and dashed when down, the starbase's when docked), each Klingon wearing one of four marks that the engine's own lines carry from sector to sector, and facing the ship. The same symbols sit on the course wheels' rims, lead the target pills and fill a legend beside the C's glyphs, so one mark means one thing everywhere; the stars breathe slowly, out of step, which is the one motion with no engine line behind it and stops under reduced motion. The charts leave an unscanned quadrant empty, mark a supernova with the radiation trefoil, and the long-range scan shows the edge of the galaxy as such. The bridge now sends the engine's own `l` at the first `Command:` prompt and whenever the ship arrives in a new quadrant, while the long-range sensors work, and folds the scan's lines in the ship's log under one dim head. The arrow keys walk the scan; Enter presses a sector; the engine's bell is no longer a glyph in the log.
- 2ea9a84: The trek bridge moves: each frame replays an engine line or a state change, and the log scrolls with the picture. Frames play in the lines' order. A torpedo is an orange-red photon with a white heart and flickering pulses that flies the track the engine printed, point by point, trailing a comet tail; a Klingon flies the sectors its `moves to` line names on a red track, or off the edge when it escapes, and the long-range cell it fled to blooms; a kill, a nova, a misfire and a supernova burst at their sectors after the node flare; a phaser beam joins the ship to the Klingon the hit line names, a Klingon's shot reaches the ship and flares the shield ring, which loses the absorbed share the line reports (and no beam is drawn when the line names no sector); a move lays a dashed track from where the ship was to where the state puts it, a pulse runs it and the ship slides with it, and a crossing runs the ship off the edge, dims and rescans the grid, blooms the long-range cell that becomes HERE and runs it in from the matching edge. A command pill, a view or Esc jumps the picture to its end, and reduced motion always does. Four cues join the bridge's voice, `nova`, `supernova`, `klingon-pass` and `shield`, for now played with the nearest models in the bank until their own are chosen.

### Patch Changes

- 4e14d8e: Internal: the moving trek bridge is proven, under two new laws: one mark everywhere, and a frame replays a printed line. A scenario on seed 13 counts the frames the picture played against the log's lines kind by kind, checks the torpedo's frames are the printed points and the kill's burst follows its line, reads the same Klingon mark on the scan, the wheel and the target pill, sees the long-range scan filled by the standing order at the first prompt, and presses a view pill during a quadrant crossing to find the ship landed at once with the log whole; a lint keeps every mark drawn from the one symbol table.

## 0.35.0

### Minor Changes

- 747193f: The trek bridge opens from the ARGUS command line in either console: prefix-`:` or the LANG capsule, then `trek`.

  Under the terminal console `trek` typed at the prompt is the pty's and plays as text; the command line is the way to the bridge there. The surface claims only a game: `trek --credits`, `--help` and `--version` answer in the session as before.

## 0.34.0

### Minor Changes

- 5cdc0c8: ARGUS has a voice: every sound synthesized in the browser from a spectral model, and the trek bridge heard by rule.

  A cue is a compact spectral resynthesis of a reference clip (partial tracks and noise bands), played through Web Audio; no recording ships. The bank names a cue for each of the game's events and one computer beep for each of the bridge's pills: a pill that only opens, sets or answers beeps, a pill that does something is heard as the thing, and the alerts, hits, kills and docking are heard from what the engine shows and says. The frame's own four beeps go through the same voice; a deployment that keeps recordings of its own still hears them, because the porter now names its sounds folder's files at `sounds/index.json`. The audio pill is the one mute. The analysis tooling that makes a model from a clip is in `tools/trek-sound`.

### Patch Changes

- 779ccf9: Internal: the trek bridge is proven by a smoke scenario and four AEGIS laws that name what it must keep.

  `trek-bridge` runs on the transcript lane: the page hides behind the bridge, the setup is answered by pills, a move goes through the engine with a pressed sector a tenth of a quadrant, the station views draw, the computer answers through the engine, the voice's bank plays, and Esc asks before LEAVE ends the game with the console back at READY. The laws: a program may take the screen, a program gives the screen back (a lint), a bridge answers the prompt in front of it, a pill that acts is heard as the thing.

## 0.33.0

### Minor Changes

- f42918a: trek takes the screen in ARGUS: a bridge drawn from the state the engine shows, played through its controls.

  `trek` typed at the transcript console opens the bridge over ARGUS and runs the session's `trek` as the operator's own command. The bridge reads the state the engine shows before each `Command:` prompt (a header of condition, ship, mission and position, the short- and long-range scans, the galaxy chart as the ship knows it, engineering) and answers the engine's questions one at a time from controls lit by the question: command pills, a course wheel, sliders for distance, warp factor, rest and phaser units, pills for choices, and a strip for the questions the engine asks on its own. The ship's log is the game's own words, read only. LEAVE BRIDGE (and Esc, which asks first) abandons the open question; the engine reads end of input and ends the game as the C does, and ARGUS comes back. bsd-trek gains `bsd-trek/host` (the state's types and the C's tables and codes, with no engine behind them, for a host that draws the game), its styling wrapper passes `state_show` through, and end of input is asked for once. The session's `trek` reads an abandoned question as end of input.

- 171bbe4: The trek bridge gains its station views: HELM, TACTICAL, ENGINEERING and COMPUTER, drawn from the engine's state.

  HELM and TACTICAL enlarge their stations beside the short-range scan; ENGINEERING is the damage control report whole, with repair times in flight and docked, the ship's reserves as gauges and a rest preview; COMPUTER is the galaxy chart large with the computer's requests as pills and its arithmetic (course and distance, warp and impulse cost, phaser effect, the score) worked live beside the engine's own answer. Manual phasers play bank by bank at TACTICAL. A station names its step and offers CANCEL where the C has a "never mind". The score stands in the header. A pressed sector's distance is sent in quadrants, as the C reads it (the bridge sent sectors before), and the frame's two elbows are joined.

### Patch Changes

- 21649d1: A running command can show its surface a typed event, and trek shows its state at every Command: prompt.

  `OutputSink` gains `event_write(kind, data)`, the wire gains the `event` message (daemon to the command's origin surface, live only), and the ARGUS client hands events to its host. bsd-trek's `TrekTerminal` gains `state_show`, called with a deep copy of the whole game state before each command is asked for; the session's `trek` sends it as `games.trek.state`. The recorded C games replay unchanged; a terminal that only prints leaves `state_show` out. This is what a bridge that draws the game reads, instead of the printed scans.

- Updated dependencies [f42918a]
- Updated dependencies [21649d1]
  - bsd-trek@0.4.0
  - @fnndsc/menu@0.27.0

## 0.32.0

### Minor Changes

- fb6813d: Any running command can now be stopped, with Ctrl-C or the console's new STOP capsule. A host process it started is killed, and a command that does not end when asked is abandoned after three seconds so the session is free again. A chell that disconnects stops its command, and Ctrl-C reaches a host program in the terminal.

### Patch Changes

- c1ad144: Full-screen host programs such as vi, top or your own zsh now work in the ARGUS terminal when host control is on. `!cmd` typed there runs in the terminal's own pty, and Ctrl-C reaches it as an interrupt.
- 5dadfdd: The terminal console's text is the old console's size again, and a new clear command empties the console. The terminal had taken the page's larger size because xterm measured it before the console's styles applied. clear empties the screen and scrollback in a terminal and the record in the transcript; Ctrl-L still clears the screen alone.
- Updated dependencies [fb6813d]
  - @fnndsc/menu@0.26.0

## 0.31.0

### Minor Changes

- 66f1956: sl, cmatrix, rain, asciiquarium, tetris and snake play in the terminal they are typed in; --pane draws them in ARGUS's GAMES pane. The programs move to `@fnndsc/menu/games` so chell and ARGUS run the same ones; chell takes the screen (alternate screen, raw keys, the console's hues) and gives it back on q, Esc or Ctrl-C, and marks the console `playing` meanwhile. The transcript console, with no screen to play on, keeps the pane.

### Patch Changes

- Updated dependencies [66f1956]
  - @fnndsc/menu@0.25.0

## 0.30.1

### Patch Changes

- d26f22c: Listing /proc/jobs and entering a feed no longer wait on CUBE: the roster check runs behind the answer after 250 ms. A session booted from a door's token keeps its folder lookups memoised, as a password boot always did; a lookup that finds no folder (a shared feed's own path) is kept 15 seconds instead of asked again by every caller; `ls` reads a listing once; a parent's fresh listing answers whether a child is a folder; the PACS server list is kept a minute. The terminal console's text is the transcript's size again.

## 0.30.0

### Minor Changes

- 90b7688: The ARGUS console is now a terminal by default wherever the daemon offers one; TRANSCRIPT on its drawer goes back. A browser's terminal can no longer run anything on the daemon's host. Its chell used to declare that it could, so `!cmd`, host pipe segments, `edit` and `download` would have run on the daemon host. These requests now go to the browser that owns the terminal, which refuses `!` and host pipes by name, opens its own editor pane and saves downloads in the browser. Questions stay in the terminal. A terminal's chell marks for the page whether it is at its prompt, running a command or asking, and the page shows it as `data-terminal-state`. Ctrl-C at an open question now abandons it, so the command that asked is told and ends. Commands typed in the page's own terminal move the page as its console's commands always did: a game opens the GAMES pane, `say` speaks and a `cd` re-lists the files pane. An answered pane question is recorded in the terminal's scrollback. A line the terminal wrapped reads back as one line. The smoke suite drives either console (`SMOKE_CONSOLE=terminal|transcript`), and the nightly gains a transcript lane (#1125).
- 554fd24: The ARGUS console can be a terminal: press TERMINAL on the console's drawer, or type `console terminal`. xterm.js then draws the chell the daemon runs for this page, so the browser console is the same shell as a terminal's, with its own prompt, line editing, history, completion and questions in line with their output. It uses the console's font and colours, and a reload reattaches the same terminal. Touch devices get a key row (ESC, TAB, CTRL, arrows). The choice is remembered per device. A daemon that could not build node-pty offers no capsule, and the console stays the transcript. What ARGUS itself runs, such as a pressed DELETE's `rm -i` with its output and result, is mirrored into the terminal, and the daemon no longer echoes that command to the page's own consoles, so nothing prints twice. A pressed verb's question still stands on its pane, console open or closed, and a question with no pane is shown on a sheet over the stage. The transcript stays the default until the smoke drives the terminal (#1125).
- 6bde343: ARGUS's own words now work from any chell on the session, including `desktop show`, `view runs` and `dag census on`. A browser declares the subjects its language claims (whole subjects such as `dag`, `desktop` and `pane`, and only listed verbs of shared ones such as `file open` and `help keys`). The daemon then routes a single command in a claimed subject to that browser instead of the engine, and the chell prints the browser's answer. The browser that owns a chell's terminal answers first, then the most recently active one. With no browser attached, a subject claimed whole is refused by name, and a shared subject stays the session's. Tab completion offers the claimed words. A browser can also send a note to its own consoles, printed above the line being typed. A terminal's chell now tells the daemon which terminal it draws. This is the groundwork for ARGUS's console becoming a terminal (#1125).
- 7645d3c: The ARGUS console is the terminal wherever the daemon offers one; the transcript is a deprecated fallback for hosts without node-pty. The CONSOLE capsule and `console terminal|transcript` are gone; the transcript shows only where the daemon offers no terminal, and its first line says why (install python, make and g++ and reinstall). `CALYPSO_NO_PTY=1` starts a daemon that offers none, for exercising the fallback.

### Patch Changes

- Updated dependencies [90b7688]
- Updated dependencies [554fd24]
- Updated dependencies [6bde343]
  - @fnndsc/menu@0.24.0

## 0.29.0

### Minor Changes

- 1a2a0d0: An open question shows across the session: `? N WAITING` on the ARGUS status strip, and `? N waiting` in chell's prompt. The daemon counts the questions open on every surface: they ride the heartbeat's lane (which surface asked what, and for how long) and every prompt context. ARGUS names each one in the strip's title and adds an ASKING row to the lane instrument; `who` says what each surface is waiting on. A question no longer freezes the session, so this is how a game paused in another tab, or a confirm left in a terminal, is not forgotten (#1128).

### Patch Changes

- 7fefdbe: The console now uses JetBrainsMono Nerd Font Mono: the prompt's segments and icons sit on the same grid as the text. Share Tech Mono had none of those glyphs and borrowed them from MesloLGS NF at another width; the new face holds every glyph the prompt, the listings and the scans use at one cell (measured), with MesloLGS NF kept behind it for the rest. It is bundled as WOFF2 with its OFL licence. This readies the console for the terminal it becomes (#1125).
- Updated dependencies [c73c81b]
- Updated dependencies [1a2a0d0]
  - @fnndsc/menu@0.23.0

## 0.28.6

### Patch Changes

- 216760d: SHARE VIEW gives you the lines that put a colleague exactly where you are. The new header pill (and `desktop share` in the console) shows your current view as a short script starting from `desktop clear` (which keeps your own screen as a PANES card, then goes to the dashboard), and copies it. Pasted or typed into the ARGUS console, the script rebuilds the same panes, graph settings and selected job.
- 6aa7bc6: A view can be sent as a link or a file, and opening one is safe. SHARE VIEW's COPY LINK gives a link that opens ARGUS on the same view, and `desktop load <file>` opens one kept in ChRIS. A received view shows its lines and asks before running, runs only view commands (never `rm` or anything else in your session), changes your graph settings for that visit only, and says where it stopped if it cannot finish. FILES panes now record their folder too (`file open <folder>`).
- d5a3b1c: Everything the RUNS graph shows can now be set from the console, and a desktop records all of it. New: `dag pulse|census|gravity on|off`, `dag draw spheres|stars`, `dag select <feed or job>` (the JUMP TO fly-to) and `dag enter <job>` (then ENTER NODE). `desktop show` now writes every graph setting and the feed or job on stage, so the script replays the same view anywhere.

## 0.28.5

### Patch Changes

- 2086f4e: A download's row never freezes, and a cancelled download stays cancelled. Every question the row asks the session has a 5 s deadline: a session that stops answering reads LOST TOUCH WITH THE SESSION, and a cancel with no answer says so and can be pressed again. A cancel made while CUBE was still answering no longer lets the download start anyway.

## 0.28.4

### Patch Changes

- 3c8d56a: A download shows how far it has got, from the press to the end. A transfer row stands at the foot of the screen at once: waiting for CUBE, then bytes of the whole with the rate and the time left, then done, failed with CUBE's reason, or cancelled, with CANCEL to stop it. The daemon counts the bytes it passes (`/vfs?progress=<id>`, `cancel=<id>`) and holds the probe's stream for the browser's save, so CUBE is asked once instead of twice.
- 5102036: A place's link is always in sight, and copying it says so. FILES shows the link under every path trail and RUNS shows it in the graph's corner (the selected node, else the feed), in full behind a LINK pill. A press copies it and the pill reads COPIED, or SELECT + COPY with the address selected where the browser has no clipboard. A row's LINK points that line at the row. The LINK pill on the RUNS rail is gone.
- 36cf130: A FILES pane that cannot list its place says so instead of standing blank. A pane opened on a folder (by a link, a walk or BACK) whose listing fails now reads COULD NOT LIST with the session's reason, on its bar and in its field, and the console notes it.

## 0.28.3

### Patch Changes

- 11a9212: A census is drawn as smoothly as a shape, and blooms with the wave. Census members took an 80-face icosahedron, faceted on a 4K screen; the cut now scales with how many are drawn (980 faces up to 2,000, 320 up to 20,000, 80 past that). Each census stage blooms as the wave lands on it, as a lone node's lamp does (none past 400 stages). PULSE stands on by default; a feed view kept before reads the new default for pulse alone.

## 0.28.2

### Patch Changes

- 91c93c0: A listing's columns give way when the pane is too narrow, instead of running under the frame's edge (#1067). The lowest-ranked columns stand aside until the rest fit, the bar says how many, and a wider pane brings them back. In RUNS, NODES goes first, then TIME, SIZE, OWNER and PROGRESS; ID, TITLE, STATUS and CREATED always stay. FILES and PACS do the same. The black square no longer covers the last column.
- 9065319: A feed shared with you is marked NEW until you open it, across logins (#1065). RUNS leads with a NEW SINCE YOUR LAST VISIT block, each row marked with who shared it, and the bar counts them. Opening a feed takes its mark off, and CLEAR NEW takes them all. `proc feeds --new` lists them and `proc seen` clears them. Your own feeds and public feeds are never marked.
- Updated dependencies [9065319]
  - @fnndsc/menu@0.22.2

## 0.28.1

### Patch Changes

- e29bf91: A feed shared to you is seen on your next look at the roster, not after the next ten-minute walk (#1058). The roster's delta reads each collection's newest page and walks whole when the total moved, so a share, an unshare or a deletion lands on the visit that follows it. `proc feeds <q>` matches a feed's title, its `feed_N` name and its id; a bare id the roster lacks is asked of CUBE live and adopted, or refused with why (not shared with you, or shared to a group you are not in). `ls /proc/jobs/feed_N` asks the same way. In ARGUS a RUNS filter that names a feed by id and matches nothing asks the session too: the row arrives marked, or the field says what CUBE answered. The roster frame gains REFRESH (`proc feeds --fresh`), and the bar says `CHECKING CUBE FOR THE FEED LIST…` while any walk runs and `FEED LIST CURRENT · n NEW` when it lands.
- a0f0160: Jump to a feed or a node by its number (#1061). `proc jump 639204` goes to the node, `proc jump feed_4389` to the feed, asking CUBE for anything shared since the roster was walked. A bare number that is both a feed and a node is never guessed: chell names both, and RUNS asks which. RUNS gains JUMP TO on the roster frame: it asks for the number, enters the feed, and selects the node once the graph is drawn, without moving the console's working directory.
- b95fedf: A link opens ARGUS where it points (#1061). `url [path]` in chell prints the door's address with the path as its fragment, LINK on a RUNS graph copies one for the selected node or the feed, and LINK on a FILES row for that folder or file. Opening the link lands there once: a feed or node in RUNS, anything else in FILES, without moving the session's working directory. The door comes from `CHELL_DOOR`; without it `url` prints the fragment and says so.
- Updated dependencies [a0f0160]
  - @fnndsc/menu@0.22.1

## 0.28.0

### Minor Changes

- 639b840: ARGUS over a backend other than ChRIS shows the frame alone: files, the console and its own tiles (#985). Before it builds, ARGUS asks the daemon `GET /backend` (token-gated; porter adds the token behind a door) and installs the ChRIS composition only for ChRIS; an older daemon is ChRIS. What ChRIS owns in the page's markup carries `data-composition`, and a saved ChRIS preset falls back to home. The FILES tile's description is the composition's (ChRIS keeps its own words). The smoke stage `frame-alone` checks both sides.

### Patch Changes

- be5f8b3: Nothing changes on screen: the DICOM image and tags panes are built by the ChRIS composition (#985). The panes and the verbs that open them move to `compositions/chris/dicom.ts`, bound to the surface by `chrisDicom_make`.
- 3060fa1: Nothing changes in the console: the ARGUS language takes ChRIS's words from its composition (#985). `language_extend` adds a composition's subjects, the views, claims and listings it adds to frame verbs, its chords and its verb lines; `compositions/chris/lang.ts` holds runs, dag, node, universe, PACS's listing, image and tags.
- 5afa298: Nothing changes on screen: RUNS and the universe are built by the ChRIS composition, not the frame (#985). Their builders move to `compositions/chris/panes.ts`, made from a context the frame hands in. The frame's DOM helpers move to `frame/dom.ts`.
- cd68355: Nothing changes on screen: the ChRIS composition hears its own share of the session's signals (#985). They move to `compositions/chris/signals.ts`; the frame keeps the prompt, the status bar, the lane, the restart control and the cascade.
- 322606e: Nothing changes on screen: what ChRIS puts on the stage is the composition's to declare (#985). `compositions/chris/stage.ts` names RUNS, the universe and PACS as primaries, their presets, and the panes ChRIS splits in; the frame adopts, mounts and registers what it names, and primaries are registered rather than fixed.
- a0b567f: Nothing changes on screen: the dashboard's ANALYSES, PACS and UNIVERSE tiles are the ChRIS composition's (#985). They move to `compositions/chris/tiles.ts`; the frame keeps its own tiles and places a composition's among them, its lead taking the wide seat when it has more to say than home.
- 6268376: Nothing changes on screen: every route from a result to its pane is one table the session's composition fills (#985). `frame/modelRouter.ts` holds the routes per channel, the claims an empty pane answers, and the watch listeners. The ChRIS composition installs RUNS, the universe, PACS, and DICOM images and tags (`compositions/chris/routes.ts`); the frame routes only listings and its own panes.
- 183aa7d: Nothing changes on screen: the daemon's attach answer names the session's backend, and ARGUS reads it (#985). menu's `attached` message gains an optional `backend`; calypso fills it from the backend it hosts (`chris`, `null`). ARGUS's `attachBackend_get` reads it, and an older daemon without the field is ChRIS, so a new ARGUS against an old calypso draws what it always drew.
- 3175b3d: Writing into a missing folder says `No such file or directory`, as on a disk, rather than making the folders. `touch` and `mv` go through the backend's filesystem (#1001). touch writes with the mount's `write`. A file already there is kept as it is when no content is given, and a projected file takes text only. ARGUS makes `~/gather` before it writes the cohort there, and waits for it. mv moves into a folder the destination names, keeping the source's name. It says a missing source by name and passes the mount's refusal on once (CUBE cannot overwrite). The shared helpers (`entry_at`, `folderTree_make`) live in `builtins/fs/entries.ts`. The native mount drains what looking up a missing parent said, as `pathHolders_find` does.
- 012b966: Ctrl-B ; after a split returns to the pane you split from (#1049). The layout gave a split's new pane (and a moved pane) focus without recording the pane that had it, so tmux's last-pane key had nothing to go back to and Space then flipped the wrong pair.
- 0d3cf0b: A session over a backend other than ChRIS no longer wears ChRIS's brand (#985). The header logo, the credit line's ChRIS clause, the brain splash, the favicon and the ChRIS packages in the version stack are the composition's; any other backend gets an empty splash, one console line naming the backend and a neutral favicon. A ChRIS session is unchanged.
- Updated dependencies [183aa7d]
- Updated dependencies [27f3021]
- Updated dependencies [6752575]
  - @fnndsc/menu@0.22.0

## 0.27.2

### Patch Changes

- Updated dependencies [8d15909]
  - @fnndsc/menu@0.21.0

## 0.27.1

### Patch Changes

- Updated dependencies [5bb17f6]
  - @fnndsc/menu@0.20.0

## 0.27.0

### Minor Changes

- 77e3eba: The keyboard now reaches every pane's frame and every listing's rows: PACS search to series needs no mouse. Over a listing, ↑↓ move a row cursor, Enter indicates a row and Enter again opens it; → or Ctrl-B r takes the keys into the frame, where ↑↓ or Tab walk the verbs and ← leaves. Esc in a pane's text field hands the keys back, a prefix focus move takes them out of the console, and Ctrl-B & (or `pane close all`) closes every pane.

## 0.26.7

### Patch Changes

- f9244ad: The universe's star threads now carry the pulse wave in SHAPE mode too, not only in CENSUS. A finished run's threads replay stage by stage and a live stage's stream; faint scenery rests, and a thread a replay or hand-off has hidden carries no wave. `universe state` also reports the median edge length and the longest edge with the two stages it joins.

## 0.26.6

### Patch Changes

- bd0af06: A census's connecting lines now carry the pulse wave, so information travels down every connection in a big feed. Past 20,000 connections a census draws lines instead of tubes, and under STARS it always draws threads; both used to sit still and now stream into a live stage and replay a finished run exactly as tubes do.

## 0.26.5

### Patch Changes

- dc75d9b: CENSUS on a feed shells every job again, in RUNS and inside a universe descent, instead of looking like SHAPE. A feed view's nodes are tubed but no longer marked solid, so orrery's census no longer holds them out; the canvas now says how many jobs the census holds (`data-census`).

## 0.26.4

### Patch Changes

- c5e033d: A feed now looks the same from the RUNS roster and from the universe. Either way it is one tree, root on top, every node lit with its tube. Both doors read the feed with one builder, and the universe's descent lays the feed out as that tree and holds it there instead of settling it into a free-form burst. An orrery unfold can now take positions the surface laid out itself (`placed`), held where they are put.
- 71fe8a5: A feed has one frame and one memory, whichever door opens it. RUNS and the universe's descent carry the same verbs (arrangement, 3D, SPHERES/STARS, pulse, metric, hue, census, gravity, and the feed's note, tags and name), and the modes this device last chose stand in both, so a feed switched to MOLECULE in the universe opens as MOLECULE in RUNS. Inside a feed the universe shows the feed's verbs and steps the space-only ones aside; its own draw style comes back on the way out. STARS now works inside a feed: nodes become points of light on fine threads, where before every feed node stayed a sphere. An orrery node can be `tubed` without being solid.
- 10f843b: A feed entered from the universe is now live, as it is in RUNS. The universe holds the session's watch on the feed it is inside: fresh statuses patch the drawing in place, a feed that grew is redrawn where it stands, and the readout says INSIDE · LIVE, SETTLED or STALE. Both doors use one same-shape test and one patch.
- 820b8f1: A node picked in a feed shows the same facts from either door. RUNS and the universe now share one overlay: plugin, instance, status, a group's count and faults, wall time, size, the line of stages, and ENTER NODE and PROCESS, with PROCESS refused on a ×N group as RUNS always did. RUNS no longer draws its own copy of the universe behind a refused roster or when the universe is asked for; the universe pane is where the space lives.

## 0.26.3

### Patch Changes

- f504a1b: Dragging a column boundary in a listing now moves that boundary with the pointer, the way a file manager does. The two columns beside it trade the width, within their minimums. Before, a grip widened the column to its left and let NAME absorb the difference, so on a files listing every column grew away from the hand and the NAME | TYPE boundary did nothing. A double-press gives both columns back, and a boundary never moves against the hand. On a row already wider than its pane, as on a tablet, the column you drag simply grows and the row grows with it.

## 0.26.2

### Patch Changes

- 85b3f31: The console says when it is busy. Its element wears `data-busy` from the moment a line is submitted until that line's prompt returns, so a line typed meanwhile is known to be queued rather than lost. Nothing on the surface declared this before, and a scenario that typed on a fixed clock asked a pane question in a directory its `cd` had not reached yet.

## 0.26.1

### Patch Changes

- 9742de9: The dashboard's CONSOLE block shares its row with KEYS and WHAT'S NEW. every block says what it is in a line or two, and a column's grip is wider and shows a hairline whenever the hand is on the cap, so it is found before it is felt.

## 0.26.0

### Minor Changes

- c806e86: Columns in every listing can be sized by hand. Drag the edge of a column cap to size it, double-press the edge to give that column back, or press COLUMNS on the frame to give them all back; the sizes are remembered on this device, and the progress column is never sized by hand — it takes what the others give.

## 0.25.1

### Patch Changes

- 4e789d9: A narrow runs roster shortens the title before it lets the progress bar vanish. The title track gives from 24em down to 12em (with an ellipsis) and the progress track keeps at least 8em; on a wide pane nothing moves.

## 0.25.0

### Minor Changes

- 5a0eef5: A WHAT'S NEW block on the dashboard says what the installed release changed, and opens the notes as a pane. The NOTES pane lists one block per release and a row per change, the rest unfolding on a press, with LATEST/LAST 5/ALL and INTERNAL pills; when the daemon is out of date, the notice says in one line what the newer release brings.

### Patch Changes

- Updated dependencies [5a0eef5]
  - @fnndsc/menu@0.19.0

## 0.24.1

### Patch Changes

- 5b64328: `sl` on the GAMES pane flies the Enterprise — the Constitution-class refit side view from the Star Trek ASCII Art blog, credited in the source — left to right, a warp wake behind the nacelle.

## 0.24.0

### Minor Changes

- 6901a81: The games shelf (#892) on the stage: a GAMES block in the KEYS pane naming `help games`; `say` speaks and a chime is noted and spoken; and a GAMES pane — a canvas of glyphs in the theme's hues, its cell sized to the field — runs the showpieces and the arcade the kernel answers with (`sl`, `cmatrix`, `rain`, `asciiquarium`, `tetris`, `snake`): the field takes the keyboard when a game starts and Esc gives it back, PAUSE and RESTART ride the frame, a second program reuses the pane on stage.

## 0.23.4

### Patch Changes

- c198398: The dashboard shows one ▼ MORE chip, not two stacked: its body speaks only in the phone layout where it is the field that scrolls.
- 316ad34: Zooming the console (or any pane) after leaving the dashboard takes the whole page again: the header's height was measured mid-glide and the zoom slid it only a few pixels. And FILES-02 brings the files back after KEYS was opened from the dashboard (it used to think it was already home and fold the gutter away).

## 0.23.3

### Patch Changes

- 02dd705: A press on a dashboard block opens only what it names: the gutter comes back with the pane, the header stays folded away and the console stays closed (the CONSOLE block, CONSOLE-05 or the header strip bring them). Esc on the dashboard still gives the whole surface.

## 0.23.2

### Patch Changes

- 73c0087: A PACS series that arrives is no longer shown as ERROR. The retrieve watch always asks CUBE before it gives up on a series (with no retries, the default, it never did), a series not seen to finish and not yet in CUBE is UNCONFIRMED with its reason rather than ERROR, and the watch waits a minute (not fifteen seconds) for a PACS slow to begin. Progress messages carry an optional `reason`, shown on the ARGUS badge and in pull's summary. In ARGUS a fresh answer finding a series home in CUBE replaces a pull that ended badly, and a pull waiting on its first file paces again instead of drawing a still empty bar. After twenty seconds of silence a pull checks CUBE and then asks whether to keep waiting (a surface that cannot be asked waits a minute). ARGUS runs the PACS pane's pull and query as the operator's own acts rather than instrument traffic, so they can ask.
- Updated dependencies [73c0087]
  - @fnndsc/menu@0.18.0

## 0.23.1

### Patch Changes

- 9888eff: The console answers a double click on its header as every pane does (zoom, and again to restore), and the lid closes the console even while it is zoomed (it did nothing there, and so did CLOSE in the console's drawer).

## 0.23.0

### Minor Changes

- c9f9156: A session begins at the dashboard alone on the screen: no header, no gutter, no console, just the blocks, each now saying in plain words what it is for. Any press opens what it names and gives the full surface back (so does Esc). HELP is KEYS, and from the dashboard it opens alone instead of beside a file listing; CONSOLE is a block of its own. On a phone every block shows all it says.

### Patch Changes

- d04a2ef: A double click (or double tap) on a pane's header zooms the pane, and another restores it, as a title bar does on every desktop. ZOOM in the pane's drawer stays the visible way; KEYS lists the double click beside the `z` chord.

## 0.22.3

### Patch Changes

- baec61d: The UNIVERSE's 3D / 2D block acts on what is in view. Inside a feed it used to flatten the whole galaxy behind the one feed being read; now that feed alone settles flat on the plane through its centre that faces the eye, keeping the spread it had, the camera frames it again, the idle spin rests, and the space behind keeps its depth. Outside a feed the whole space flattens as before. Each feed is entered in 3D; BACK leaves the flat reading with the feed. orrery gains `flat_set(ids)` / `flat_get()` (a new graph ends it) and the `flatPositions_of` layout behind them.

## 0.22.2

### Patch Changes

- ff80b59: A shared feed's `data` opens again. Listing a /proc link into a feed another user owns walked the owner's home asking for links, and that refusal, a side question, marked the whole `ls` an error though its listing came. chili's path walk no longer leaves its link probe's refusal on the error stack; it remembers the parent it could not read instead. When a listing then fails, `ls` says so after the reason (`ls: links in '/home/<owner>' could not be read; the path was walked as written`), because a link there, unseen, may be why the path was not found; when the listing succeeds nothing is said. ARGUS's files panel draws a listing the kernel sent even when the command is marked an error, and a refused press reads every line the kernel said, so the note reaches the bar too.
- 39ffe27: ARGUS ships the LCARS sounds. The four beeps (press, arrive, retreat, refuse) are committed as `public/sounds/*.mp3`, so every install plays them; the synthesised `.wav` remain only as the fallback for a missing `.mp3`. Previously they were extracted per machine and a published install fell back to the synthesised beeps.

## 0.22.1

### Patch Changes

- 5bbe0d1: GATHER no longer fails silently. A cohort holding a gathered place (from the console's `gather add <dir>`) has no description, and the listing façade threw on that empty cell, taking every later GATHER down with no notice; the façade now draws a missing fact as empty text, and a gathered place reads as its path. The PACS query form's study terms (DATE, ACCESSION, MODALITY, SERVER) now stand over their caps; the form ended 68 px wider than the study rows.

## 0.22.0

### Minor Changes

- 51315ec: The calypso daemon knows when it is stale. It fingerprints its own packages' code (version and compiled scripts' content) when it starts, reads the fingerprint again on every attach and once a minute, says `stale` in its attach ack, and pushes a `stale` message when the answer flips. ARGUS says CALYPSO DAEMON OUT OF DATE only when the daemon says so, so an ARGUS-only release no longer alarms every running daemon; an open ARGUS learns of an upgrade within a minute. A daemon too old to report `stale` falls back to the build-stamp comparison.
- fe4b6b4: The calypso daemon is restarted by its own operator, behind a door. A RESTART pill stands beside LOG OUT, and the out-of-date notice's cure "Restart the calypso daemon" is a control. Both ask first in the notice's spot ("Restart the calypso daemon? You'll stay logged in; …"), naming what a restart would cut off right now: the running command, unsaved edits, other attached browsers and chells. YES asks the door to restart and follows the greeter back in; another ARGUS on the session says why it dropped and follows on its own. The daemon's heartbeat now lists the attached surfaces (id and kind) and its attach ack gives each surface its own id.

### Patch Changes

- 2d26368: Four defects the smoke suite's reds were hiding, fixed. `feed rm` now drops the feed from the session's index at once, so the RUNS roster stops listing a feed this session removed. The RUNS pane records the cwd on every promptline, so a pick is no longer replaced by a stale "move" minutes later. A follow superseded by a hand pick no longer takes the pane when its answer arrives late. RUNS pressed over a graph now leaves the graph whole (watch released, title and canvas cleared), and a feed listing brought by another command no longer pulls the roster over a graph.
- Updated dependencies [51315ec]
- Updated dependencies [33e4f1d]
- Updated dependencies [fe4b6b4]
  - @fnndsc/menu@0.17.0

## 0.21.1

### Patch Changes

- 1663bba: A run OPENed from the DAG listing and left by Esc comes back to a roster with nothing lit. The press's acknowledgement (the lit row and the dimmed rest) waited for the roster's own rows to settle it, but a run's answer is its graph taking the pane, so the row stayed lit, the rest stayed dimmed, and no press could clear it. The DAG pane now settles it when the graph lands, when the feed is refused, or when Esc backs out before the graph arrives.

## 0.21.0

### Minor Changes

- 685ed59: ARGUS and the calypso daemon say when they are different builds. ARGUS's build writes its stamp into the bundle; the calypso daemon reads it once at start and reports it in its attach ack (`stack.surface`, optional in the wire schema). When ARGUS's own stamp differs, it says which is older and what to restart — on the status strip, in a dismissible notice, and on the console: "ARGUS is newer than the calypso daemon, so some controls won't work. Restart the calypso daemon." or "ARGUS is older than the calypso daemon. Refresh to load the new ARGUS." A remote chell prints one line at attach when its build differs from the daemon's.

### Patch Changes

- Updated dependencies [685ed59]
  - @fnndsc/menu@0.16.0

## 0.20.0

### Minor Changes

- 4128890: A scrolling field answers its edges, as a phone's list does. Meeting the top or the foot — a scroll come to rest there (the wheel, a finger, an N MORE press that reaches the end), or a wheel or finger pushing past an edge the field already stands on — flares that edge in the theme's hue and gives the field's contents a small bounce. Every field that wears the MORE chip gets it, through `more_wire`; the script only says which edge was met (`data-edge`), the stylesheet draws the flare and the bounce, a spinning wheel is one meeting, and nothing moves under `prefers-reduced-motion`.

## 0.19.0

### Minor Changes

- e057d20: ARGUS edits a file in a pane (#831, slice 3). The kernel's `edit <file>` (and `feed note edit N`) opens an EDIT pane beside the focused one: CodeMirror 6 as a guest field, loaded on demand and painted from the theme's tokens; SAVE and REVERT on the mode frame, lit only while the field differs from the file; the bar says DIRTY or SAVED; Ctrl-S saves and Esc gives the keyboard back. Every save is the line the operator could have typed, `touch --withContents='<text>' '<path>'`, echoed and run, so the transcript holds each save and a feed's note is written through its projection. A second `edit` of the same file finds its pane and keeps unsaved changes; a desktop card brings the pane back on its file. brasa fixes found on the way: the semicolon splitter honours a backslash escape (an escaped quote no longer ends the quoting, so a later `;` inside it no longer splits the line), and an empty value is a value (`--withContents ''` writes an empty file instead of touching the empty word as a path).
- 2826f2b: A text file offers EDIT (#831, slice 3b). A file row whose extension is not on the binary list offers EDIT in ARGUS, a feed's note seen through `/proc` included; it runs `edit '<path>'` as a visible line and the kernel opens the editor pane, asking first for a file of a megabyte or more. The binary list moved into the contract package (`EDIT_BINARY_EXTENSIONS`, `path_isEditable`, `EDIT_CONFIRM_BYTES` in @fnndsc/menu), read by the kernel's `edit` for its refusal and by the surface for its offer, so the two cannot disagree. `feed note edit` help now says it edits in the surface's editor. New `docs/cube-feed-coverage.adoc`: each part of a CUBE feed, the kernel verb or path that reaches it, and the known gaps (rename, group permissions, revoking a grant, making a feed private again).
- c1cf57e: An edit crosses the wire to a browser (#831, slice 2). The daemon's `edit` request now names the file being edited (`path`), and a surface may answer `opened`: it took the file into an editor that stays open, so the command saves nothing and says `(opened in the editor)`; each save made in that editor will run as its own command line. The argus client hands an edit to a host editor hook and answers at once that it opened, or refuses in words when it has none (the hook is installed by the editor pane, slice 3). `feed note edit N` is now `edit /proc/jobs/feed_N/note`: a terminal's editor and a browser's pane open the same text and save it the same way, and the title is set with `feed note N --title`.
- 50d41d7: ARGUS shares and renames a feed (#853, slice 2). A feed row offers RENAME (and so does an entered feed's graph frame): it asks for the name with the one it has and writes `/proc/jobs/feed_N/title`, and the graph's bar reads the new name at once. SHARE asks a choose question: the CUBE groups you belong to (from /etc/group) and EVERYONE as pills, the ones that already hold dimmed, and a field for a user; each pick runs `setfacl -m` visibly and the question comes back until DONE. The row's SHARED WITH readout becomes marks — each user, each group, and PUBLIC — each with a × that asks "Stop sharing feed_N with …?" before `setfacl -x` (or `setfacl -m o::-`) runs. The listing façade's readout takes an element as well as words; a choose question's pill can carry a label and the bar wraps when its pills outgrow a line. Fixed on the way: a press in a pane's question bar retracted the mode frame and dropped the row's indication, and consecutive visible lines' answers piled into the first one's console block.
- 51da853: ARGUS shows and changes a feed's tags (#831, slice 4b). The kernel's roster model (`feed.list`) carries each feed's tags from the cached tags index (one read per tag, never per feed). The runs roster marks a feed with its tags after its title, in one theme hue; a press on a mark filters the roster by it (`tag:`, a new filter-only term in the listing façade), and its × on the indicated row takes it off. A feed row offers NOTE (the editor on `/proc/jobs/feed_N/note`) and TAG. TAG asks a new `choose` question: your tags as pills (the worn ones dimmed), a field for a new name, DONE to end; each pick runs `setfattr`, a new name `mkdir /proc/tags/<name>` first, all as visible lines, and the question comes back with the tag held. A graph on stage reads its feed's note and tags when entered and shows ADD NOTE or EDIT NOTE, TAG and the marks under BACK, re-read after an editor save. A note is never read for the roster (CUBE's feed list says nothing about notes: ChRIS_ultron_backEnd#737).

### Patch Changes

- Updated dependencies [2826f2b]
- Updated dependencies [c1cf57e]
- Updated dependencies [51da853]
  - @fnndsc/menu@0.15.0

## 0.18.15

### Patch Changes

- d635b67: A question that stands on a pane stands on the console's line too (#826): RUN's feed title, a delete's confirm, MKDIR's name, a cohort's name are answered on the pane or at the prompt, whichever comes first, and the other place closes. An answer typed at the prompt no longer runs as a command while the pane waits.
- 60530c8: The DOWNLOAD smoke proves what ARGUS owns (#830): the name and bytes the page hands the browser to save, and nothing handed over for a file the session cannot read; headless Chromium saves no download at all, so the disk proved nothing about the surface. The smoke driver's CDP calls now reject with the method and the browser's words when refused, instead of resolving as if they had worked.
- a414a4a: The PACS query form stands on its listing's grid again (#825): the form has a cell for the listing's control column, so PATIENT and MRN are typed over the PATIENT and MRN they fill; the levels read their shared leading tracks (fold, PATIENT, MRN) from one declaration, and the aegis lint holds the levels and the form to it.
- ef43797: The older-page notice speaks plainly (#837): "ARGUS has been updated in the background — refresh this page", where the word "refresh" is the link that reloads; the console says the same sentence, and the smoke reads the words from the module so the two cannot drift.

## 0.18.14

### Patch Changes

- e5f44e8: Cleanup, slice 2h: the browser — the files pane as the host builds it, its readers and preview provider, its rooted listings and history, its binding to the cwd, delivery and MKDIR, its row and selection verbs — is a module of the host (`app/browser.ts`, `browser_wire(context, hooks)`), its path readings exported and unit-tested. No behaviour changes.
- 790daf6: Cleanup, slice 2i: a pane's chrome — the drawer behind its handle (the binding radio, SPLIT and MOVE with their direction capsules, chord titles, CLOSE) and the children a kind adds (a browser's CWD binding and frame verbs, a graph's node and feed verbs) — is a module of the host (`app/paneChrome.ts`, `paneChrome_wire(context, hooks)`), one named function per part. No behaviour changes.
- 3620f4d: Cleanup, slice 2j: the console language's host — what a typed sentence may do to the stage: focus and the pane verbs, the opens, the image and tags verbs on the pane a target stands for, a desktop serialized as the lines that put it back — is a module of the host (`app/consoleHost.ts`, `argusHost_build(context, hooks)`); the "itself, its group's, or the only one on stage" resolution, spelled twice, is one function. No behaviour changes.
- c1bc5b4: Cleanup, slice 5a: the UNIVERSE pane's `control` (one run of fifteen `if (verb === …)` blocks, 138 lines) is a table of named verb methods, and its constructor's frame pills and Esc are wirers of their own; the DAG pane's `envelope_observe` hands an indexing answer and a graph to two named takers. The aegis lint holds every argus function under 150 lines and every file under 1,200 (law a-part-stays-a-part), a module factory measured by the functions inside it and what still stands past a ceiling named with its reason and capped where it stood. No behaviour changes.

## 0.18.13

### Patch Changes

- 403e480: Cleanup, slice 2e: where a question stands — on the pane that provoked it, as an errand beside it, or on the console when no pane can carry it — is a module of the host (`app/asks.ts`, `asks_wire(context, hooks)`): the errand host, the errand, its abandon, the pressed verb's pane and the pane ask. No behaviour changes.
- 0da0f73: Cleanup, slice 2f: a /bin entry as the graph it is — the pipeline's and the plugin's readers, the stage, the dive into a node, the readout painter, the form a bound catalogue makes of it and the diagram's mode frame — is a module of the host (`app/binView.ts`, `binView_wire(context, hooks)`), its pure parts exported and unit-tested. No behaviour changes.
- 403e480: Cleanup, slice 2d: the session's cohort — the header band, the GATHER pane, the file it is kept in, its reveal and retreat — is a module of the host (`app/cohort.ts`, `cohort_wire(context, hooks)`), and the band's and the pane's handler sets, spelled twice before, are one set parameterised by where the work lands and where a question stands. Stage verbs unit-tested in jsdom. No behaviour changes.
- ea8003e: Cleanup, slice 2b: the desktop — the stage captured as a script of console lines and replayed, with the births the opens record and the replay place they read — is a module of the host (`app/desktop.ts`, `desktop_wire(context, hooks)`), its capture split into one action per pane and its replay into one step per action, unit-tested in jsdom with a recording stage. The host hands it its open verbs as hooks and keeps its call sites. One dead constant (console sub-verbs no one read) removed. No behaviour changes.
- 0bdc87c: Cleanup, slice 2g: the keys the stage answers — Esc as a ladder of named steps retreating one level a press, the prefix chords, the prefix itself — are a module of the host (`app/keys.ts`, `keys_wire(context, hooks)`), the command line, the errand, the dives and the chrome its hooks. No behaviour changes.
- 0b90f54: Cleanup, slice 2c: inside a node — the rooted browser over the canvas once the camera has flown into a sphere, its hops, its way out, Esc's two levels and BACK — is a module of the host (`app/nodeOverlay.ts`, `nodeOverlay_wire(context, hooks)`), the host's files body, rooted listing, row verbs and file readers its hooks; the host context stands above its first module now, the layout and the dormant groups read when called. The image-panes smoke scenario enters the FILES domain before it opens the viewer, which its restore check assumed. No behaviour changes.

## 0.18.12

### Patch Changes

- 92cc3e8: Cleanup, slice 4: the UNIVERSE pane's descent, climb, cluster and plugin framing are one scene word each (`descent`, `frame`, `unfold`, `relight`), and its own `flying` flag is gone for the scene's `moving()`; the DAG pane reads a feed's model into scene nodes through `features/dag/sceneGraph.ts` (`dagGraph_build`, `dagMetric_of`, `hueLegend_build`), pure and unit-tested. No behaviour changes.
- ff537bd: Cleanup, slice 2a: the host's eight panel maps are one roster (`PanelRoster` in `app/panes.ts`: filed by pane id, read by kind), the host has a context its modules read (`app/hostContext.ts`: layout, panels, pane instances, subjects, dormant, sound, and the terminal and client read when called), and the first module is wired through it: the pane verbs (`app/paneVerbs.ts`: a bar note, move, flip, resize, the chord keys for a title), unit-tested in jsdom. No behaviour changes.
- 65248d0: Cleanup, slice 1: four facts the surface spelled in many places have one source each — the sides (`app/sides.ts`), the pane bar's states and their writer (`features/roster/bar.ts`), the primaries and the pane kinds as a union (`app/panes.ts`) — and the aegis lint fails any file that spells them again. No behaviour changes.
- 1003267: Focus names a pane on stage: after a preset change the layout's focus could still name a pane that had left (the launcher), so the HELP tile and `pane split` from the focused pane opened nothing (#816). A tree that loses the focused pane now hands focus to its first leaf.

## 0.18.11

### Patch Changes

- 72a7ccc: Help lives on the stage: a HELP pane (the prefix chords and the verbs as a listing, filterable) opens from a HELP tile on the dashboard and from the typed `help pane`; `help keys` and `help verbs` print the tables in the console. The keys reference `docs/keys.adoc` is generated from the one chord table (`npm run docs:keys`) and the aegis lint holds it to the table.
- affc300: The rest of tmux's table as prefix chords: `;` the last pane, `q` every pane's `@id` on its bar, Space flips the pane's split (beside becomes above), `!` breaks the pane out (alone on stage, the arrangement it leaves a PANES card), Ctrl-arrow moves the boundary beside the pane a step (the first keyboard resize: `pane resize left|right|up|down [percent]`), `w` PANES, `[` the console's scrollback takes the keys; `pane flip` and `pane focus last` as verbs.
- 629c1c3: Prefix chords: with a pane's drawer open (Ctrl-B), one key presses one of its capsules — tmux's `%` `"` `z` `x` `o` `:`, `h j k l` to split, `H J K L` to move the pane, `m` to arm MOVE, `u f v` the binding, `1 2 3` the claim, `?` the table — and the arrows focus the pane in that direction; Tab still walks the verbs. Each capsule's title names its key; `argus keys` prints the table.

## 0.18.10

### Patch Changes

- 88437cc: A tab icon: the ChRIS mark on the page's own ground, for the surface and for the door.
- 55fbf6c: Every scrolling field says it holds more: the node readout immersed in a DAG, the errand pane's answer, the dashboard's tiles, the PANES desktop, the slaved viewer's body and the PACS workspace now wear the `▼ N MORE` chip and hide their scrollbars like the listings, the file view, the band and the frames already did; the gather pane's and the CSV table's mounts no longer scroll around the listing field inside them. `MORE_FIELDS` names every scrolling field and the aegis lint holds the stylesheet to it. And an opened image fills its field keeping its shape (`object-fit: contain`) instead of being stretched to the width under a 60vh cap.
- 40acb72: A pane can be moved: the drawer's SPLIT label is a pill now, beside a new MOVE pill, and the four direction capsules act under whichever is lit — SPLIT opens a new pane on that side as before; MOVE (one press, then the drawer falls back to SPLIT) moves this pane there, detached and re-split onto the nearest block on that side, a side it cannot go dimmed first. The mover keeps focus and its bar reads MOVED <SIDE>; `pane move left|right|above|below` is the same verb typed, refused by name ("already rightmost", "the only pane on stage").
- d7ec90d: A moved pane returns where it was moved to: a desktop card and a dormant group record the stage's tiling at dormancy (leaves as action indices) and lay it over the replayed panes, since a birth alone cannot say "beside that whole block".
- d057e99: The layout tree learns to move a pane: `leaf_move(pane, side)` detaches the pane and re-splits the nearest block on that side (the former sibling when none), opening even; the only pane on stage and a pane already at that edge are refused by name. The drawer's MOVE pill and the `pane move` verb follow.
- 4863f32: A frame pill answers on its pane's own bar: the UNIVERSE layout, captions and replay pills had narrated their one-line answers into the console as notes (a cycle through the layouts filled it with their descriptions, no command typed); the answer now holds the pane's state bar for a moment and the standing readout returns, and the console carries only what was typed or asked there.
- 8260d33: A press is acknowledged: the activated row lights and the rest dims, its capsule works, and the pane bar reads `OPENING <name>` until the listing lands or the kernel refuses (then the reason, on the bar); a repeat press on the same row is absorbed.
- Updated dependencies [4864a34]
  - @fnndsc/menu@0.14.0

## 0.18.9

### Patch Changes

- 8b9b990: A field that holds more than it shows says so: every scrolling field (listing, frame, file view, band) hides the browser scrollbar and wears a `▼ N MORE` / `▲ TOP` chip at its foot, through one façade helper.
- b381cd5: A file's content view scrolls inside its pane instead of running past its foot; the header band's grip stands (and breathes) on the resting face too, so the band can be dragged before any face is chosen.
- 5c31b8b: A page older than the server's build says so where the operator looks: the image pane reads `ARGUS WAS UPDATED ON THE SERVER · RELOAD THIS PAGE` on its field instead of failing silently, and the page notice says what it is and the cure; the stale chunk is no longer swallowed into a TypeError.

## 0.18.8

### Patch Changes

- cbd71cc: A refused file read says why: the kernel names the status and reason (403 not yours to read, 404 no such file, 502 CUBE could not serve it), `/vfs` answers with them instead of 404 for everything, and an image pane that lost a slice reads the reason out. `porter --end <who>` ends one session so the next login boots on the current kernel.

## 0.18.7

### Patch Changes

- 08e85b7: BACK heads the graph pane's frame (to the roster, or asks for one), and a tap on the node facts plate's own ground stands it down — a phone has no Esc and the plate reads as background.

## 0.18.6

### Patch Changes

- 74eb31e: In the 2D projection a node's disc is drawn on its tubes, not under them: the disc draws after the tubes without the depth test, as a sphere's near hemisphere covers a tube end in 3D.

## 0.18.5

### Patch Changes

- 1f0b0bf: Header band and listing nits: Esc retracts the band's frame with the panes'; a frame that holds more blocks than its field is tall says so with a `▼ N MORE` chip instead of a scrollbar, and an indicated row no longer scrolls its field sideways; a finished pull paints the full bar with its count (not the word PULLED) and a rebuilt cohort row keeps it; a JSON file opens pretty-printed and highlighted with RAW / PRETTY.

## 0.18.4

### Patch Changes

- 98b59e8: The cohort listing takes the PACS series listing's index hue, and an indicated row's progress bar keeps its colour inside a black well, so a 100%-pulled selected series no longer reads as unfetched.

## 0.18.3

### Patch Changes

- bbf8ce0: The header band says when it holds more: a cohort longer than the band shows `+N MORE · ON STAGE` at its foot (pressed, the whole cohort goes on stage), and the band's drag grip is visible at rest and takes a finger.

## 0.18.2

### Patch Changes

- ba34698: The console's foot (and the header band's) resize by touch: the drags follow pointer events with the pointer captured, the strips take `touch-action: none`, and the console's thin strip takes a touch across a finger-sized band.

## 0.18.1

### Patch Changes

- 7645517: A node's view has a way out without Esc: at the node's root the listing's way up reads EXIT NODE and leaves the node, and EXIT NODE stands first on the node's frame. The separate INSIDE strip is gone; the node's browser covers the pane's frame, so one frame and one elbow stand.

## 0.18.0

### Minor Changes

- fbd3f0a: The session lays the universe out itself: once the index is whole the daemon runs orrery's engines for every layout in a worker thread and keeps the places (`proc layout <name>` reports `laying` progress meanwhile). orrery is published; `layoutInput_build` builds the engines' input one way for browser and session, and the universe graph builders live in `@fnndsc/menu`. ARGUS waits on the session's progress instead of settling the same space, keeps places only for the view on stage (SHAPES apart), redraws a view already seen where it stood, and gives the session only default-physics places.
- fbd3f0a: Data facts reader v2: a series in CUBE's PACS store is described by CUBE's own series record (asked once per patient) before any header is read, and each feed records `sourceFeed` when its data lies in another feed's output. Under DATA that lineage is drawn as a faint thread from the source feed's root (`joinFaint`: a thread, never a tube).

### Patch Changes

- Updated dependencies [fbd3f0a]
- Updated dependencies [fbd3f0a]
  - @fnndsc/menu@0.13.0

## 0.17.0

### Minor Changes

- 0f9ae74: The universe laid out once per identity: `proc layout <name>` answers where a surface last laid the universe out under a layout, and `proc layout put <name> <places>` keeps it beside the index checkpoint. ARGUS puts each settled layout and, in a browser that keeps none, draws from the session's copy at once, settling only feeds new since.
- 7c1250f: ACCRETION on the universe's LAYOUT block (`universe layout accretion`): the space grown in the order it was made, each feed sticking to kin (feeds that ran the same plugins) more readily than to strangers; later feeds accrete without moving anything; `universe regrow` grows it afresh.
- 16f8558: CAPTIONS on the universe frame (`universe captions on|off`): the hubs' words over the picture drawn or not, kept with the other frame choices; captions sit on a dark plate so they read over a bright cloud.
- 8851db3: CONSTELLATIONS on the universe's LAYOUT block (`universe layout constellations`): every plugin a ringed star placed by what runs with what, every feed pulled to the stars it ran; a star's tip reads `pl-x · n feeds · e% errored`.
- e59a8d7: DATA on the universe's LAYOUT block (`universe layout data`): every feed hung from what it began from — a hub per format, then per DICOM modality, then per series-description group — each hub a captioned nebula sized by its feeds; a hub's tip reads its path and count, a press lights its feeds.
- 8cd7a3a: REPLAY on the universe: the space's history played back feed by feed in the order they were made, each shown with a flash where it stands now and the day on the bar. A block on the mode frame (REPLAY, PLAYING, PAUSED, REPLAYED), `universe replay [speed] | pause | stop | at <date>`, and Esc ends it. Needs a daemon that dates its feeds.

### Patch Changes

- a0927ec: In CONSTELLATIONS a plugin star is a handle: a press lights the stages it ran across the sky and shows its facts with OPEN IN /BIN, a double press frames them, and `universe plugin <name> | off` does the same by word. A study folder handed to the surface's image opener finds its series again (it read the listing's shape wrong).
- e61a6ad: On a touch screen, pinching out of an entered feed or cluster climbs out one level, as a double tap went in: once the camera stands half as far again as the descent framed it. A smaller pinch, to see a feed whole, stays. BACK stays on the mode frame.
- d1da8ac: `proc universe` carries what each feed's data is (`data`: format, and for DICOM modality and series description) once the index has read it. The reader follows a copy job's links (to files and to folders), reads newest feeds first, four at a time, gives a feed that never answers 45 s before moving on, records a DICOM-named file whose header will not read as DICOM with the reason, and stamps each record with its reader's version so a better reader reads feeds again.
- 5aec39e: Each universe layout keeps its own places again: a switch no longer files the current space under the layout it is switching to, which made every layout recall the one before it.
- Updated dependencies [d1da8ac]
- Updated dependencies [0f9ae74]
- Updated dependencies [d8e160c]
  - @fnndsc/menu@0.12.0

## 0.16.5

### Patch Changes

- ac55e18: DOWNLOAD saves the file or says why not. The page fetches the file with its own credentials and saves only an answer that is the file, under the name the daemon gives it (else the path's basename); a login page or a `not found` is no longer saved as a broken file named `vfs` — nothing is saved and the console says why.
- a46fe8b: A dropped slice is asked again: slices load eight at a time, each refused one is retried three times with a growing pause, one with no answer in 30 s counts as refused, and whatever is still refused puts RETRY n on the image frame to ask again for just those.
- f319057: ZOOM on an image only zooms: a one-finger drag under ZOOM panned the view, because the library's zoom pinched and panned by default. `image state` prints what the field shows (layout, tool, slice, and per viewport its scale, focus and window), and the smoke drives every frame block by mouse and by finger and reads the field back.
- 7b4853b: On a phone the listing caps no longer run under the mode frame's elbow, whose black fillet cut a notch out of the PATIENT cap: caps clip at their own clear line. The PACS command line wraps, so EXPORT CSV is no longer cut off at the pane's edge.
- d9fc76f: The universe lands the same way on every device: each molecule's turn in the galaxy, spokes and clumps layouts is seeded from the molecule itself, so a lab's universe is repeatable and a new feed turns no other.

## 0.16.4

### Patch Changes

- aff458c: A census drawn as spheres joins its jobs with tubes and pulses, as a feed's stages are joined (up to 20,000 edges; lines beyond).
- f2ef100: The frame meets itself on every screen: the header's band sits level with the gutter's elbow at any height (it broke on screens shorter than about 1000px), and a long pane title no longer pushes the panes past the right edge — the title ellipsises and a drawer's verbs wrap.

## 0.16.3

### Patch Changes

- e847e49: The frame on a phone: below 700px the gutter slims to a rail read by number, the header's ARGUS WEB face (audio, theme, versions) folds behind a ≡ pill, the dashboard stacks its blocks in one scrolling column, and nothing holds a desktop width — the right side no longer runs off the screen.
- cb01d69: Touch: the universe and DAG panes take a pinch to zoom, two fingers to pan, one to orbit or pull, a tap to select and name, a double tap to enter; the image pane steps through a series with two fingers up or down.

## 0.16.2

### Patch Changes

- 53d43f6: `mkdir` follows POSIX: `-p`/`--parents` makes missing parents and accepts an existing folder; without it a missing parent is "No such file or directory" and an existing folder "File exists". `rm` says "Is a directory" for a directory without `-r`, reads `--recursive`/`--force`/`--interactive` whole, and stays silent on `-f` of a missing operand. `mkdir`, `rm`, `cp`, `mv` and `touch` refuse an option they do not have, by name, instead of skipping it or taking it for a path. argus ensures `~/gather` with `mkdir -p`.
- 38572b6: Tubes follow a pulled node and a pull no longer explodes the feed; tubes are the DAG pane's default edges; a finished feed's pulse replays in a cycle, lighting each stage with a blooming glow as the pulse lands; a running stage blinks with its stream until done; the feed on stage arriving again with the same shape patches in place instead of resettling.

## 0.16.1

### Patch Changes

- 44fd994: argus: DICOM and NIfTI views load again. The image engines glued the page's origin to a byte URL that answers relative since the surface went under a prefix, making every slice an invalid URL (`http://host:4180vfs?…`); they now resolve it against the page. In the universe, a click takes the star the tip names — the space holds still under the pointer — and the camera flies toward it, frames the entered feed whole, and draws its edges as tubes thick enough to read. Under CENSUS, an entered feed now stays solid spheres in tubes and the camera no longer re-parks on every rebuild; `universe state` reports what the pane holds.

## 0.16.0

### Minor Changes

- 5ccff72: argus: the universe settles in a worker — off the page, and running in a hidden tab. A LAYOUT block (`universe layout galaxy|spokes|clumps`): GALAXY (default) lets the space find its own emergent shape, now started near rest (26,000 spheres in about 90 s instead of 150); SPOKES fans every feed out from its hub and CLUMPS packs them, both as a hierarchy in seconds. Each layout keeps its positions, so returning to one already seen redraws at once. Up close, edges are lit tubes carrying pulses from parent to child: live edges stream, a finished feed fires one wave in run order. The wait readout now truly disappears when a settle ends (it used to stay on screen at its last figure); a near feed turns solid by its nearest sphere, and a star never swells past 28 px.

## 0.15.0

### Minor Changes

- 5caeef6: argus: the universe draws stars. A STARS / SPHERES block on its frame (STARS by default; `universe draw stars|spheres`): every node a point of light at its sphere's true size, errored ones drawn as embers over the glow so red stays red, edges as faint threads, a cluster's halo as a nebula glow that is still its handle; an entered feed stays solid, and CENSUS draws its members as stars. On the GPU the same space went from 20 to 60 frames a second. The frame's four choices (draw, view, scale, density) are now kept per identity.

### Patch Changes

- b92c96a: argus: under STARS, a feed near enough to read turns solid as a whole — past about seven pixels on screen, back to stars below five — crossfading its stars into lit spheres and its threads into edges. Its spheres exist only while it is solid, so detail follows the camera and the frame stays at 60 fps.
- d6dac25: argus: a page older than the build its server now has says so. When a tab loaded before a deploy asks for an on-demand chunk the server no longer has (the image engines load this way), argus writes one console line and shows a notice over the stage, "ARGUS WAS UPDATED ON THE SERVER — THIS PAGE IS OLDER", with RELOAD. It used to fail silently: an image pane never opened.
- 6233301: argus: a wait over two seconds shows its progress (new AEGIS law). Opening the universe no longer holds the page: a large settle runs in slices with a bar over the field (`SETTLING 3,034 SPHERES · 43%`), and the field says `ASKING THE SESSION FOR THE SPACE` until the answer arrives instead of a title claiming `0 FEEDS`. A space re-shown with remembered positions (a login, a reload, the climb out of a feed) appears at once, and a landing during a sweep settles only its own molecule.

## 0.14.0

### Minor Changes

- f3f68e3: argus: every job in the universe. A DENSITY block on the universe frame (and `universe density shape|census`) draws every job of every stage as its own point in one instanced mesh, shelled around its stage; hover and click still name the stage beneath the pointer. A cluster's halo is never shelled as jobs.

### Patch Changes

- b254ee4: argus: a click in the universe no longer re-settles the space. Selecting a node only paints it (it used to rebuild the scene and refit the camera — the zoom-out and pause before every descent); the dimmed field behind an entered feed takes no pointer, so a click or double click inside always lands on the feed's own node; a space re-arriving keeps a camera the operator has placed and is held during a descent; the bar reads ENTERING FEED n with the pill ASKING while `feed diagram` runs, and an ask that yields nothing says so on the console; inside a giant feed the camera frames the bulk of the nodes, not the outliers.
- 11a0dd1: argus: inside a feed in the universe, ENTER NODE (and a double click on a node, and `universe node <instance>`) flies into the node and opens its data inside it as a rooted browser; Esc flies out. It used to move the session's cwd, which said nothing on the field.
- cb76c3b: argus: the universe turns about what the camera looks at. The idle spin, the orbit, the wheel and the pan pivot on a focus set by every fit and flight, so an entered feed stays in the middle of the frame when the spin resumes. Entering a feed or unfolding a shape no longer freezes the page: the settle simulates only the nodes that move and spheres share geometry (about 10 s down to about 1 s). A pull on a sphere moves only its own molecule, and a dimmed halo inside a feed takes no pointer.
- f2b6a80: argus: the universe pane gains a GRAVITY block and `universe physics charge|link|collide|gravity on|off` / `universe physics reset` by word, the DAG pane's knobs for the space.
- f297468: argus: the file browser's way home is one press. A `~` row leads the listing above `..` anywhere but home, showing the home path beside it, and the path line above the listing is a trail whose every segment but the last goes there (starting at `~` under home, `/` elsewhere). Both move the browser exactly as a directory press does.

## 0.13.0

### Minor Changes

- 5b78288: argus: the universe can fold across feeds. A VIEW block on the frame (and `universe view feeds|shapes`) switches the top between every feed as its own molecule (the default, the whole compute structure) and one molecule per pipeline shape, sized by the feeds folded under it and reddened by how many of them erred at each stage; a click on a folded shape unfolds it into its members in place. The scale block's second word is now ALIKE.

### Patch Changes

- 5a95cac: argus: the UNIVERSE takes the stage — its own preset and primary pane, entered whole from the dashboard tile rather than split beside a browser — and its frame opens to the bar's width like every other field's, so the blocks stay on screen.

## 0.12.0

### Minor Changes

- de26df4: argus: a cluster has a handle. Every shape's anchor in the UNIVERSE is drawn as a halo sized by the feeds it gathers; hover names the shape and its count, a click brings the cluster into view (the shape lit, the rest dimmed, the camera framing it), BACK or Esc returns; `universe cluster <feed>` from the console. A feed entered from a cluster climbs back to the cluster.
- 637c819: argus: the descent into a feed. A click on a sphere in the UNIVERSE flies into its molecule, unfolds the feed into its graph in place (the kernel's own collapse as the budget) while the rest of the space dims, and frames it; inside, a node's facts and verbs (ENTER NODE, PROCESS), OPEN FEED into a RUNS pane, Esc or BACK to climb out. `universe enter <feed> | back | open` from the console.
- c82f514: argus: the UNIVERSE is its own pane. Opened from the dashboard's tile beside the errand host, one per stage; RUNS-02 stays a feed viewer. Hover over a sphere names the plugin group and the feed it belongs to. The space breathes after the index is whole (arrivals drift in, status changes recolour, gone feeds leave), hugs a lone molecule instead of scattering it, and remembers where its molecules settled per identity across reopen and reload.

### Patch Changes

- dac2d96: argus: the console opens on the ChRIS brain at rest and the session's greeting from `motd ARGUS` — name, feeds, jobs, failure rate, what is running, a fortune — in place of "two projections of one CALYPSO session".
- 50f8a4e: argus: a sphere in the universe weighs its jobs on a log scale and is hued by the share of them that failed, not by the worst one; the tip says how many errored; a SCALE block (JOBS / FEEDS) joins the frame. An 80,000-job group with a dozen failures no longer eats the field as one red giant.
- Updated dependencies [dac2d96]
- Updated dependencies [50f8a4e]
- Updated dependencies [c82f514]
  - @fnndsc/menu@0.11.0

## 0.11.0

### Minor Changes

- 50f358b: ARGUS: a cohort can take the stage, as a second view of one set.

  A band is right for reading and curating a cohort and wrong for two hundred members with a filter on. The band's frame carries ON STAGE, which puts the cohort on the main panel as a pane and retracts the band.

  What makes that a second view rather than a second cohort is that the set moved out of the panel. A `Cohort` holds the members, the name and the feed, and tells whoever shows it when it changed, so two panels render one set: removing a member in the pane empties the row in the band without either telling the other.

- 149957f: ARGUS: the cohort rides the header, as the session's own.

  A cohort spans PACS series and will span directories, so it never belonged to a pane — and opening it as a companion pane rearranged the workspace on every gather. It is now the header's third face, on the mechanism the other two use: a button selects it, pressing that button again sends the band away, and the workspace never moves either way.

  The face is a proper field, rule and elbow and spine, because a cohort is a listing: its rows' verbs ride the row zone and PULL and REMOVE ride the frame.

  The band is one height for every face, since a face that sizes to its content moves the workspace beneath it. The boundary it shares with the body is a drag strip with the console drawer's rules read from the other side, and the height is remembered.

  Gathering reveals the band the first time and then respects a dismissal, moving only the count on the button. The cohort is kept in the session at `~/gather/current.json`, so a refresh keeps it and a second surface sees the same one; SAVE still writes the named manifest.

- 161e54d: ARGUS: a cohort shows what a series shows, and a frame pulls what it holds.

  The GATHER pane described a series in columns of its own while the answer it came from used different ones. A cohort is an organized subset of that answer, not a second kind of thing, so one declaration now serves both: a gathered row carries the same SERIES, STATE, MODALITY and FILES columns as the PACS listing, state badge included, with MRN riding along because a cohort may span patients where a study's series never do.

  Both frames also carry the verb that acts on the whole listing. PULL n SHOWN on the PACS frame retrieves every series the listing is showing, which is the filtered set when a filter is on. PULL n on the cohort's frame retrieves the members CUBE does not hold yet. Each is one command over many operands, since twenty pulls is twenty lines to audit and the kernel already takes a list.

- 07f3783: ARGUS: a CSV opens as the table it is.

  A delimited file opened as a `pre` of quoted lines. It now opens as a listing: the header record becomes the caps, the records become rows, and it gets the frame, the sort and the filter every other listing has. RAW stands beside CLOSE for when the quoting is the thing being read.

  The file is read rather than split. A field may carry the delimiter, a newline or a doubled quote, and splitting on commas turns one such row into several wrong ones; `.tsv` is read by its tabs. A first record that is not a header — a blank, a repeat, or a bare number among its cells — is kept as data with the columns numbered, since inventing names out of values would hide a row. A ragged record is filled rather than refused.

  The view is bounded at five thousand records and says so when the bound bites.

- 0f3deaa: ARGUS: a file can be gathered.

  GATHER was a place-only verb in the browser, on the belief that a run is given a directory and a gathered file would be a member no run could take. Checked against CUBE's source rather than repeated: `pl-dircopy` copies nothing — its `--dir` is CUBE's `unextpath`, a comma-separated list of paths whose validation checks only that the caller may read each one, and whose runtime handles a file explicitly. Proved live: three files handed to dircopy became three link files at the feed's root, no copy made.

  So a file wears GATHER now, keyed by its path like a directory, and "three and only three files" is a cohort a run can be given. Not on a projection: a gathered view of /proc is a member nothing could hand over. The cohort's refusal of a mixed feed stands for one more slice, until the kernel gains a verb that hands a path list to dircopy, and its note now says that instead of claiming dircopy takes one directory.

- 369b20d: ARGUS: a cohort member has a kind, so a cohort can hold places as well as series.

  GATHER now stands on a browser's directory rows beside PROCESS, and a member carries what it is: a series, a directory, a file.

  The kind keeps the verbs honest, which is the point of having one. PULL is offered only on a series that is not home, since a place is already in ChRIS. IMAGE only on imagery, so a folder of tables is not offered a viewer. PROCESS on anything with a place. The cohort's bar counts what it holds — `1 SERIES · 1 PLACE` — rather than calling everything a series.

  CREATE FEED refuses a mixed cohort by name: a feed is rooted by pulling its members, a place cannot be pulled, and the kernel roots a feed on one directory rather than several. It says so and says what to do instead, rather than rooting a feed on the series and leaving the places out.

- 8a8dc25: A patient answers to a number: `@PAT001`.

  A PACS answer asked of two patients showed `1` beside each — the patient level had no kind, so it counted itself dim per group. Patients are now a kind of their own: `PAT001`, `PAT002` in their own sequence, lit on the pane, and `pull @PAT001` or `gather add @PAT001` hands a verb every series of every study of theirs, as the row's own GATHER does. A patient has no path of its own, so its address is minted from what names it (`patientAddress_of`, in the wire package, the same string on both sides); a patient the PACS answered nothing for has nothing to hand and wears no number.

- 1bdf876: A row wears the number it answers to.

  A row of the session's last answer can be named by the number beside it — `gather add @2,3,6`, `image @1` — so the number is now DRAWN beside it. The listing façade mints a leading index pill for any level that says how its rows are addressed, and no pane draws a number itself.

  What is numbered is the kernel's ANSWER rather than a rendering of it, so a console table and a graphical pane count the same rows. The lit number is found BY ADDRESS, not by counting down the screen, so a sorted or filtered listing keeps each row's own number instead of renumbering under the operator.

  Every listing leads with the column and every row counts itself; only the rows the kernel reaches wear a LIT number. In a PACS answer that is the series, while the patient and study levels above count themselves dim — the distinction is the hue, never the digits, so a number nothing answers to cannot be mistaken for one that does. Numbers are zero-padded to the widest in their group, so a fourteen-series answer reads 01…14 and the column stays a column. The lit hue is the pane's FRAME hue (`--listing-index-hue`, set per pane), because the pill is chrome and not content: an orange pill beside the browser's orange kind glyph read as one blob and the number stopped being a number.

  The surface learns which listing is numbered from a retained `numbered` message: brasa announces it as the answer changes, calypso relays it and replays it to a surface attaching late, and the addresses travel with it (capped, past which a long listing is numbered in the kernel and unnumbered on screen). The same shape regard already travels in.

  Law: `a-row-wears-the-number-it-answers-to`.

- 9cc1514: argus: a surface under a prefix.

  The daemon serves this bundle, its wire and `/vfs` from one origin at its root, and the page said so in absolute terms — `ws://<host>`, `/vfs?…&token=`. Behind a door (the porter, which will proxy one identity's daemon under `/s/<identity>/` on an origin every identity shares, over TLS) the root is somebody else's and `ws:` on an `https:` page is refused. Every address is now derived from where the page was served: the page's directory is the daemon's mount, the socket scheme follows the page's, and the byte route is `vfs?…` relative to the page. At the root nothing changes.

  A page sent through a door arrives at `…/?door` with no token, because the door holds the token and puts it on the proxied attach itself; the page attaches at once with an empty token instead of showing an attach form for something it is never told. A page that holds a token still puts it on its own requests.

- 3bbc65a: ARGUS: a study and a whole filtered table can be gathered, not only a series.

  The cohort is unchanged — it holds series — and what was missing were ways in.

  A study row carries GATHER when any of its series is home. It takes those and says in the transcript how many it took and how many are not in CUBE, since a set says what became of every member.

  The table's GATHER rides the frame, because it acts on the field. It reads `GATHER n SHOWN`, stands down at zero, and takes the series the listing is showing — which is the filtered set when a filter is on. It takes the series the filter left standing, never the studies they hang under: a study survives because a child matched, so sweeping its siblings in would gather exactly what the filter excluded.

  A filter also opens a row it kept only for a child's sake. A filter that hides its own matches behind a fold has not answered, and a verb that reads the field could not see them either.

- 1cb8d03: ARGUS: a field verb acts on the whole answer, a cohort reflects the pull, and it says which study it came from.

  PULL and GATHER read "what is shown" off the painted rows, and a fresh answer has every study folded — so the count was zero and the verb withdrew itself on exactly the table an operator most wants to act on. A fold is a way of looking, not a way of choosing. What is shown now means the filtered set while a filter is on, and the whole answer when none is; the blocks say which, reading `PULL 245` on a fresh answer and `PULL 16 SHOWN` under a filter.

  A cohort is a reflection of the same series, not a copy, so it moves with them. Badge elements are now a registry keyed by series UID holding every element standing for that series in any pane; a progress tick repaints them all. A cohort's row walks NOT RETRIEVED → RETRIEVING → ✓ PULLED during a pull, wherever the pull was started.

  The cohort also carries STUDY beside MRN, so gathering a study leaves the operator able to tell which one they took, and its frame gains REMOVE, which takes every member out — a row's REMOVE takes one, and emptying a cohort one row at a time is not a gesture anyone wants.

- 5b520c7: An index says what it counts.

  `@2` said nothing about what it counted — in a PACS answer every study read "1", being the only study under its patient — so a bare number is no longer an index. A handle names its KIND and its place in that kind's sequence: `@SER3`, `@STD001`, `@FIL2,3,7`, `@DIR2-4`. One sequence per kind runs across the whole answer, so a handle is a name rather than a position and a sorted listing does not renumber it; zero padding is how the pill draws it, not something to type.

  What a row hands over differs by kind. A series, a file or a folder hands over its path; a STUDY hands over its series — what the surface's GATHER on a study hands over — so `gather add @STD001` and `pull @STD001` act on the whole study from a console exactly as a press does. A verb refuses a kind it does not take, by name and at expansion: `image @STD001` says "image takes a series or a folder or a file; STD001 is a study" instead of resolving to a path and failing three steps later for a reason that names nothing typed.

  On the surface the pill draws the handle, lit in the pane's frame hue on the rows the session reaches, and a study row wears `STD001` where it read a meaningless "1". The `numbered` message carries each row's kind, place and address, so a pane finds its rows by address and draws the code the operator would type.

- 3c6a0d3: ARGUS and kernel: the gather gesture is reachable, and an exported table is visible where it landed.

  Three faults found by running the operator's own flow against a live PACS.

  **GATHER SHOWN was invisible.** It was put on the results mode frame, which is the closed spine at rest: measured live, 22px wide and `visibility: hidden`. It now stands beside EXPORT CSV on the command row, where the verbs that act on the whole answer already live.

  **GATHER was offered only once a series was home**, so on a fresh answer, where nothing is home, the gesture did not exist. A cohort is a set of targets and the feed it roots is made by a pull over its members, so a series is gatherable once it can be named: a PACS path, or the fact that it has landed. Query, filter, take what matched, fetch it as a set. PULL still means bring this one now.

  **The export was not broken; the listing was stale.** The CSV writer wrote straight to CUBE and never invalidated the folder's cached listing, which every other fs verb does — so `cat` returned the file while `ls` and every browser showed the folder without it. The write now invalidates the folder it wrote into, and the one that shows a folder it had to create. The WROTE readout also opens that folder when pressed.

- 21f8d21: The door itself: the porter logs a browser in and argus leaves by the door it came in.

  porter: `GET /login` asks for a username and a password; `POST /login` (form or JSON) trades the password for a CUBE token, starts or joins the session, sets a signed HttpOnly SameSite=Lax cookie naming it (Secure behind TLS, a day long by default) and sends the browser to `/s/<key>/?door`. The cookie gates the boot stream, the mount and the wire: a browser reaches only the session its cookie names; without it, the door (302), a refusal (401) or a dropped upgrade. `POST /logout` clears the cookie and leaves the session running. `PORTER_SECRET` signs the cookie; given none, one is made up per start and said so.

  argus: a LOG OUT pill beside AUDIO and the theme, in the frame's hue, standing only on a page that came through a door; pressed, it tells the door to forget this browser and goes to the door's login. The session is not touched. Law: a-surface-leaves-by-the-door-it-came-in.

- 43b9440: The space of everything run here: the wait is drawn with what is known, and UNIVERSE is a face.

  While the job index warms, RUNS-02 had nothing to show but a refusal and a moving figure. Now the session reports each feed as the index reads it — its jobs collapsed by plugin per place in its pipeline (a fan of three hundred conversions is one node of 300), with a status on every node — on the prompt context (`procWarmup.landed`), and the pane draws them as they arrive: every feed its own small DAG, floating free like molecules in a solution, counts as weight and status as hue, feeds of one pipeline shape pulled together by an unseen anchor so the space settles into constellations. Every node is real. When the index is whole the roster takes over, as before.

  `proc universe` answers the same picture from the cache at any time, whole or warming, and says which; the dashboard's UNIVERSE tile opens it on the RUNS canvas. A feed's status words are now the DAG's own (`finishedWithError`, `started`, …) wherever cumin derives them from counts, so a feed on a surface wears the hue its jobs would.

### Patch Changes

- f94480e: ARGUS: the PACS field fills its pane.

  A PACS answer stopped a third of the way down a full-height pane, rows cut mid-line and black beneath: `.pacs-listing` was capped at `34vh` — a cap on the viewport, from the day the PACS workspace stood in the header row above a console and had to leave it room. As a body tile the cap outlived its reason. The field now takes whatever its pane leaves it and scrolls within that, as every other tabular pane's field already did.

- 2322151: argus: a refused roster keeps its words and loses its count. While the job index warmed, RUNS-02 showed the daemon's refusal with the count frozen at the instant of refusal — `(300/210012, 0%)` — beside a live figure that moved; the frozen number read as the truth. The refusal now carries only its reason; the live line beneath it is the one figure.
- d1a1c0d: argus: a file comes down as a download. DOWNLOAD on a file row saved nothing a browser could show — it opened the bytes in a new tab. It now presses the daemon's attachment URL through the browser's own save gesture, and stands beside CLOSE on a text file's and an image's header too.
- fa26e17: ARGUS: a listing opens the frame of the pane it is in, not the one it was built in.

  Indicating a row inside a node dive lit the row and put its verbs in the zone, but the mode frame never opened, so the verbs stood behind a closed frame. The listing resolved its pane once, at construction, and the node overlay builds its browser before appending it to the scene — so that listing's pane was null and stayed null, and the attribute that opens the frame was never written.

  The façade now asks the document for the pane each time it needs one, and installs its frame watcher on the first paint that finds one rather than at construction. A unit test builds a listing detached, attaches it, and requires the frame to open.

  The same stale answer had also left the MKDIR smoke scenario typing into the console after that question moved to the pane; it now answers on the bar.

- 77c73aa: ARGUS: a frame opens outside a pane, and every cohort member offers PROCESS.

  Clicking a row in the cohort selected it and left the frame shut. The façade opens a frame by writing `data-modes` on the pane the zone stands in, and the cohort's listing rides the header band, which is not a pane — so the zone filled with the row's verbs behind a frame nothing had told to open. A frame's host is now whatever declares itself one, with a pane the common case rather than the only one.

  The cohort's verbs also follow the rule the operator set. Every member offers PROCESS, refusing by name on one not yet in CUBE and saying to PULL first; PULL stands on the members that are not home; and the frame, which belongs to the whole listing, carries the cohort's PULL, REMOVE and PROCESS.

- cd7714d: ARGUS: the console's lid breathes at its end block only.

  With the console closed, the left end of its lid pulsed against the gutter's elbow, and the gutter seemed to echo it. The rule that makes every pressable block breathe had been applied to `#drawer-toggle`, which is the whole bar row at full width, so a brightness filter swept across a bar that joins a static frame member — the very thing the lid's own rule warns against. The whole-row breath is gone; the lid's pulse is `lid-beckon` on its end block, as designed.

- b748002: ARGUS: a projection offers only the verbs that can act on it.

  `/proc` and `/net` are the kernel's renderings of things that are not folders, and nothing writes them. A listing there was still offering MKDIR and UPLOAD on the frame and MOVE, COPY, DELETE and SHARE on its rows — verbs with nothing behind them to act on.

  They stand down in a projection. What a projection is for stays: a file offers DOWNLOAD, a series folder IMAGE, and a node's own data offers PROCESS. A row left with no verbs keeps its single click, so `..` still walks and a child job still hops.

  The feed a path names is also read from either address now, the stored one or the projected one. A node reached through `/proc` was being offered a new feed rather than the one it is already in.

- a8e0f87: ARGUS: a pull is not a gather.

  Pulling a series put it in the cohort. That was the PACS pane's founding model — pull as the selection gesture, when the gather was the pane's own tray — and it outlived its reason once the cohort became the session's. PULL means bring it home; GATHER means I chose this. Series PULL and PULL STUDY now queue their badges and touch the cohort not at all; the cohort is built only by GATHER.

- dc369d3: ARGUS: a verb acts while a question stands, and the export path is the whole answer.

  The console refused to dispatch any line while it was busy, and a command that asks a question stays busy until it is answered. So every verb that lowers to a visible line queued behind an unanswered question — including the errand bar's own MKDIR, whose question was what blocked it, and the browser's MKDIR, which read as dead while its listing kept refreshing on the silent channel. A question occupies the prompt, not the session: a verb the operator pressed now goes around it, echoed as always.

  The errand bar's MKDIR is gone. It made the folder the path lives in, so a field holding a directory made its parent, which already existed, and the browser walked up a level for nothing. The typed path is the whole answer: the command that asked makes the holding folder, says which one it made, and refuses by name when it cannot. A browser's own frame still carries MKDIR for making a place before choosing it.

  The WROTE readout no longer carries the kernel's colour reset into its text.

- d3a8335: ARGUS: a question a pressed verb provoked stands on the pane that was pressed, and a CSV listing has a frame.

  DELETE lowers to `rm -i`, which asks before it removes — and that question went to the console, while MKDIR's stood on the pane. The line was drawn too cleanly: a session question does belong in the console, except when a pressed verb provoked it, because the operator is looking at the row they just acted on. A verb that lowers to a command now says which pane pressed it, and the question stands there with YES / NO / ABANDON. The transcript still keeps the exchange.

  The CSV table view also had no frame to open. Two rules reached past their own pane: the content view hid `.mode-frame` by descendant, so a view bringing its own field had that hidden too, and the field variables were declared on a fixed list of containers the new field was not on. Both scoped properly; the table's spine now opens like every other field's.

- 4ce1ddc: argus: a table's frame is its own. A CSV on stage drew its rule, strip, elbow and frame against the pane rather than its field — the spine climbed into the path header over CLOSE — because the field inherited the pane body's `--mode-frame-top`; the field now owns its frame's top. And the frame carries the table's verbs, FILTER, RAW and CLOSE, as blocks; the header keeps the path and the state.
- 9339853: ARGUS: CLEAR asks before it throws a cohort away.

  Once cleared, a cohort is gone. So CLEAR on a cohort that has changed since it was last SAVEd asks on the band — "Save the cohort first?" — YES saves and then clears, NO clears, Esc leaves everything standing; a name abandoned inside the save abandons the clear too. A cohort already saved clears without a word. The session's working file is not a save; a cohort never named is unsaved.

- acbade9: ARGUS: CLEAR is a verb, and a dismissed header leaves whole.

  The cohort frame's whole-cohort block read REMOVE N — the same word as the per-row REMOVE — so it did not read as the thing that empties, and the operator looked for a CLEAR that seemed not to exist. It is CLEAR N now, the kernel's own word, and it lowers to a visible `gather clear`. DISMISS sends the band's face away and forgets nothing; its comments no longer claim otherwise.

  Sending the header away left ghosts — an elbow, a bar, a clipped title — because it slid by its last rested height, and a face that had just grown the band was taller than that. It glides by its own box now.

- 9c5a7c2: ARGUS: the cohort's face takes the whole band, and a cohort row offers the fetch.

  The band's faces are flex items in a row that packs to the right, which suits a block of readouts and stranded the cohort's listing in the last third of the screen with its columns crushed. A listing takes the field it is given.

  The cohort's rows were also written when a cohort held only series already home: REMOVE always, IMAGE and PROCESS once CUBE named the folder, and nothing at all for a member that had not been fetched — while the frame above them pulled the whole set. A member that is not home now carries PULL on its own row, lowering to the one line the operator could have typed.

- 1c169d7: The greeter: the door answers at once, and a boot is watched rather than waited for.

  porter: `POST /login` no longer holds the browser for a cold boot. A session already up is entered directly; one that must boot sends the browser to `/greet/<key>`, where the mise brain wakes — the same frames a terminal boot draws, paced by the page — and the daemon's boot rows arrive beneath it as they are written, ANSI and all, from the boot stream. `ready` rests the brain and hands the browser to the session; `failed` says why and offers the door again. The login page wears the same shell with the brain at rest. The porter serves the two modules it draws with from the installed wire package (`/greeter/brain.js`, `/greeter/ansi.js`); a booting identity is pending in the registry and reaches its mount only when its berth answers.

  menu: `@fnndsc/menu/ansi` — the ANSI-to-HTML converter and the console palette, moved from the ARGUS console so a browser greeter renders a boot the way the console renders a transcript; argus keeps the DOM half and re-exports the rest.

- d78447d: ARGUS: the cohort's block joins the header column instead of being appended to it.

  The last block of that column carries the frame's elbow, and its ground runs on into the frame sweeping away beneath it. Appending the cohort's block after it cut the corner off that shape and left the new block wearing a radius that belongs to the frame.

  It sits between the nameplate and 02-CALYPSO now, takes the light seat between the two dark ones since it is its own thing, and carries the ordinary rule beneath it. 02-CALYPSO keeps the corner it always had. The block also reads its own state from the first frame, dim while the cohort is empty rather than lit and promising something it does not hold.

- 38fbdb9: ARGUS: `..` navigates and nothing else.

  The parent row was offered a directory's verbs, computed for the place on stage while standing on a row that names the parent — so MKDIR reached from `..` said "make a directory in this listing" from a row meaning "up". It is offered nothing now, and the façade's own rule does the rest: a row with no verbs to hide keeps its single click, which is what going up should cost.

  The field's verbs were never `..`'s to lend. MKDIR, UPLOAD and REFRESH ride the frame, which is what answers to the field.

- Updated dependencies [8a8dc25]
- Updated dependencies [1bdf876]
- Updated dependencies [5b520c7]
- Updated dependencies [7bba167]
- Updated dependencies [1c169d7]
- Updated dependencies [43b9440]
  - @fnndsc/menu@0.10.0

## 0.10.0

### Minor Changes

- cd6a0ab: ARGUS: a DAG node offers PROCESS, on the overlay that describes it.

  Indicating a node shows its facts — plugin, instance, status, wall, size, data, and the lifecycle strip. It offered nothing to do about the node, so appending a run to a feed had to be reached through a browser even while the graph was on screen.

  The overlay now carries a PROCESS pill. It opens the bound catalogue on the node's own data, joined to the graph's group, so a run appends to that node; the binding reads `INPUT … → feed N · node M` as it does from anywhere else. The verb keeps the name it has on a directory, a PACS series and a cohort, since one act with two names costs a concept.

  A collapsed ×N group withholds the verb and says why: an aggregate has no single instance for a run to append to.

- fa90f05: ARGUS: a question the surface asks stands on the pane that asked it.

  Every question the surface put went to the console, and a console can be closed. PROCESS on a gathered cohort asked for a name into a drawer of zero height: the press read as dead, the surface sat waiting on a question nobody could see, and a second press was refused because one was already open. SAVE and EXPORT CSV did the same.

  A surface question now opens on the pane that provoked it, as a bar across its head — the question stated, the value editable and holding the keyboard, one committing verb reading what it will do (NAME IT, RUN, MAKE IT), ABANDON beside it, a yes/no as two capsules, and Esc abandoning wherever the hands are. The console still records the exchange, so the scrollback remains the whole story of the session. A question the session puts still belongs in the console, which now exposes itself to carry one.

  The GATHER pane also indicates its cohort row on arrival: a listing of one row has nothing to choose between, and its verbs should not have to be hunted for behind the fold capsule.

  Law `a-question-stands-where-it-was-asked` (AEGIS), enforced by the smoke suite with the console deliberately closed.

- de5508d: ARGUS: `attach` says how to reach this session from a terminal or another browser.

  An operator working in the browser who wants a terminal on the same session needs the daemon's URL, port and attach token. The surface already holds all three, since the page reached the daemon by an address carrying the token, so the console now answers for them. `attach` prints the session identity, `chell --remote` for a terminal on the same machine, `chell --remote --attach "<url>"` for one anywhere else, and the browser URL for a second browser. Nothing is asked of the session.

  The token is a bearer credential with no expiry, so the readout masks it and only `attach --reveal` prints it. An address on loopback says so, because a second machine cannot reach 127.0.0.1 whatever the token says. Law `a-surface-says-how-to-reach-it` (AEGIS), enforced by the smoke suite in both directions: the masked form never carries the token, the revealed one does.

### Patch Changes

- 6c6ca51: ARGUS: the PACS query form's fields are black again, not the browser's white.

  Every field of the query form (PATIENT, MRN, DATE, ACCESSION, MODALITY) was drawn as a white box with the frame's own light type on it, which is unreadable. The fields shared one selector list with the gather tray's name field, and removing the tray took the list's second half and the declaration block with it, leaving a dangling `#pacs-form input,` that fused onto the rule below. The fields then had no background, no border and no colour of their own, so they fell back to the browser's defaults; they also picked up that rule's `display: flex` and bottom margin.

  The block is restored: black ground, lit border, mono type, and the focus ring the command line beneath them has.

- ee75252: ARGUS: the listing inside a node behaves like every other listing.

  Diving into a DAG node overlays a browser on the node's data. That browser declared no row verbs, and a listing with nothing to hide behind an indication keeps its old bargain of activating on a single click — so alone among the surface's listings, a click there walked into the row instead of indicating it, and the mode frame never opened.

  It now declares the same verbs as any browser, computed by the same roster: a click indicates and writes the regard, a double click goes, and a node's own `data` is offered PROCESS inside the graph exactly as it is outside it.

- 934d2d3: ARGUS: a node's lifecycle stops say their names, and move while the node does.

  The strip under a node's facts was six bare dots with the stage name in a tooltip, so it could only be read by someone who already knew the lifecycle — and the one moment it earns its place is a node in flight. Every stop now carries its name, the stop the node stands at is drawn larger as well as lit, and stages the line has not reached stay dim.

  The overlay is also repainted whenever a fresh model arrives, from the feed watch the pane already holds or from a REFRESH. Before this the facts were a snapshot taken when the node was indicated, so a node that moved on kept showing the stage it was at when it was clicked.

## 0.9.0

### Minor Changes

- 3c9af17: A row's verbs live in the frame, not on the row. The files browser no longer reserves an action track on every row: indicating a file draws its verbs (DOWNLOAD, MOVE, COPY, DELETE) in the mode frame's row zone, one beneath another under the field's own blocks, and the frame slides in as they arrive; the row becomes a segment of the frame, its block colour with black type, run out to the spine; a touch on the field or Esc retracts the frame and stands the row down. The selection's verbs ride the same zone, replacing the selection bar. A row offered no verbs keeps its single click, so a directory is entered with one click again and a DICOM series folder keeps IMAGE. The façade's `rowZone` is opt-in per listing; the runs roster and PACS are unchanged.
- f549b09: PANES is now a desktop switcher: a card is a whole ARRANGEMENT, not a single image. Restoring a card brings back the domain and its tiles as they were — a PACS query beside its viewer, not the viewer beside a stray files browser. A desktop is captured as a REPLAY of console actions (`view pacs`, `pacs query …`, `image <path>`, `image layout mpr`, `image tags`) at a single `domain_enter` chokepoint every gutter domain routes through, before the preset switches, so no context is lost. Replaying rebuilds the arrangement because each `image <path>` splits itself beside its domain exactly as it did live. Cards are keyed by the on-stage viewer's series (deduped — returning updates the one card); this unifies with the existing `desktop` feature (a card is a desktop; `desktop save <name>` pins one). The narrow-PACS clip is fixed in rendering — the workspace scrolls both axes rather than clip a verb — and replay inherits it.
- d3e5494: The frame takes PACS, the browser's place has a row, and a verb lights where it now lives. PACS rows carry no verbs: a study click folds it and puts PULL STUDY in the mode frame's row zone, a series click puts GATHER / IMAGE / DIR / PULL there, and those light in the frame as the cohort and the stage change. The browser lists the place's own `.` row after `..`, offered NEW DIR / REFRESH / DELETE (and the feed's SHARE inside a feed). The indication now belongs to the field like the selection: a fold, a sort or a re-listing of the same field keeps the indicated row lit, and only navigation clears it.

### Patch Changes

- 0d99ec5: PROCESS on a cohort: the cohort's feed is made first when there is none (`pull --new-feed`, the name asked once), then a catalogue opens bound to the feed's root so a run appends to the cohort. The cohort row lights `FEED N`, which opens the feed's graph; CREATE FEED is withdrawn once the cohort has a feed; the feed travels with the desktop.
- a38bb64: A control in a row is a capsule that reads what it will do next, and the browser speaks the console's vocabulary. Every listing row keeps navigating apart from selecting: a control cell activates the row (OPEN / CLOSE folds a PACS study, OPEN enters a directory or shows a file, UP on the browser's updir) and nothing else, while the row's body selects it and puts its verbs in the frame — so a directory can now be moved, copied, removed or its feed shared without entering it; the browser's `.` row is gone and REFRESH rides the frame. The browser's rows carry the console's Nerd Font icons and the console's colour per kind, read from tokens the console publishes and held equal to the console's own table by a test.
- ab127ea: A catalogue is a desktop: leaving it for another domain and returning from PANES brings it back bound to the same input, its run strip's line verbatim and RUN ready, with the graph of a run opened beside it in the same split. The catalogue leads with RECENT, the operator's lately-run executables from the kernel's instance listing, newest first.
- 0d5f0d7: A runs layout with a graph on stage is a desktop. Leaving RUNS-02 with a feed open now leaves a card in PANES-06 that brings the graph back in the view the operator had chosen (layout, projection, scale, hue, census); before, only a second pane beside it earned a card, and even that card returned to the roster.
- 3c6555a: A pane header keeps its title on one line: a long name ellipsises (the whole of it on the tooltip) instead of wrapping inside the fixed-height bar, where it cut the letters and pushed the mode and state readouts onto a second row.
- 7c2308b: Pressing a PACS series-row verb jogged the whole row sideways and moved the capsule. Gathering a series grows the cohort tray, which shares the pane's height with the listing, so the listing lost height, its field gained or lost a scrollbar, and every row and verb shifted by the scrollbar's width. Now the PACS workspace reserves the scrollbar gutter whether or not it shows (`scrollbar-gutter: stable`), the cohort tray scrolls within a bounded height instead of stealing the listing's, and a pressed capsule reads as a press in place — it darkens to a deep hue, changing only its fill, never a dimension that would reflow the row.
- a4a38b1: A volume a run produced opens from the node that made it. The dive inside a graph knew only raster images and read everything else as text, so a NIfTI in a node's `data` answered READ REFUSED; it now asks the same rule the browser does and opens an image pane beside the graph.
- 566be78: A session begins at the DASHBOARD: one block per domain, each carrying what it holds now and ending in the verb that opens it, with rows that are doors into recent work. It is the empty state rather than a menu in front of the app — content opening takes the stage back to home, DASHBOARD-01, the gutter's first block (an inert SOURCES block until now) and the word `dashboard` return, and a capsule on the screen says whether a session starts there. A browser that has never chosen begins here once.
- 62ef29b: The frame's elbow no longer hangs in the corner when the gutter it joins has left. A zoom (and the operator's own dismissal of the gutter) slides the gutter off stage, leaving the join's fillet painted as a dark hook over the pane that begins there; the fillet now goes with the member it joins to.
- f6d818b: The DIR verb widened a PACS series row to three capsules (GATHER, IMAGE, DIR) where the action track was sized for two, so DIR clipped at the pane edge. The series action track grows from 12em to 16em, which the three capsules clear with room. Fixed track, so every series row reserves the same width and the caps stay aligned.
- 97596db: PANES-06 only stored desktops that contained a viewer: a layout of file browsers, or a runs layout, left nothing behind, because capture keyed the card on an anchor taken from the first image tile and skipped when there was none. A desktop is any arrangement with content beyond the bare domain now (a single primary pane is still not carded — it is one gutter press away). A viewer desktop stays keyed by its series; a viewer-less one is keyed by the set of content it holds, labelled by its folder or `FILES · N panes`. Verified live: a two-browser files layout leaves a card that restores both browsers.
- 15b8875: GATHER is a listing pane. Gathering the first series opens a GATHER pane below the PACS results, joined to the workspace: the cohort row over its series rows, the cohort's SAVE / EXPORT CSV / CREATE FEED / DISMISS and a series' REMOVE / IMAGE / PROCESS in the frame's row zone. The tray under the results, with its checkboxes, is gone; membership is the row. The cohort is named at its first SAVE and travels with the desktop.
- aef1a8d: The left body gutter now dismisses the way the header does. A press on the domain already shown (FILES while in files, PACS while in pacs) slides the gutter off stage left and hands its width to the workspace — a focus of the whole field, distinct from a single-pane zoom. A press that navigates still lands deterministically in that domain (the gutter law holds); only a press on the current domain carries the dismissal. The state (`data-gutter='away'`) is orthogonal to the header and to zoom, so header-away, gutter-away, or both (a full-bleed wall of panes) compose, each restored from its own edge. A pulsing left strip or Esc restores the gutter; Esc peels one layer per press — zoom, then gutter, then header. Not persisted across a reload.
- 35064c8: With the header dismissed and the console closed, both panes lost their top load-carrying frames off the top of the page. Header-away reclaimed the header's space with a negative margin sized to the header's height; in the flex column that pull amplified (a -368px margin dragged the workspace ~500px) and, with the console closed so the workspace already sat near the top, overshot past the top edge and carried the pane frames with it. The header now leaves the flow when dismissed — taken absolute and glided off the top by its own height — so the workspace flows up to fill the top exactly, console open or closed. Same family as the zoomed-pane-frame fix, one layer out.
- 59a3f96: A file browser opened in a narrow split, resolving a long CFS path, could shove the whole body to the right — the viewer's frame off the edge, the header notch out of line. Three boxes carried `min-height: 0` but not `min-width: 0` (`.files-panel`, `#pacs-workspace`, and the sticky `.files-path` breadcrumb), so a wide child (a CFS path is a long, mostly unbreakable token) could set a min-content floor wider than the pane and push the row. Each now carries `min-width: 0`, and the breadcrumb wraps within the pane rather than establishing a floor. A pane's content scrolls or wraps inside the pane; it never resizes the layout.
- 4aaad51: PANES-06 came up empty after navigating between domains. The gutter's original domains (files, dag, pacs) are primaries the orphan sweep spares so a domain switch never disposes them; PANES was added as a domain but omitted from that list, so moving to RUNS or FILES disposed the PANES pane itself and the card grid was gone on return. PANES now joins the spared primaries. A smoke scenario guards it: move away to RUNS, open PANES, assert the group is a card and restores on press.
- 480632d: PROCESS. A directory selected in its parent, a node's data inside a feed, a DAG node, a PACS series or wholly-home study now offer PROCESS, which opens `/bin` as a catalogue bound to that place beside the pane and joined to its group. A plugin row's RUN composes the line the console would take (a `cd` to the input, the executable, a new feed's title asked once), runs it, and lights a FEED capsule that opens the run's graph beside the catalogue.
- 10b99d2: Desktop restore replayed its action log one pane at a time and waited for each viewer's series to finish loading before opening the next — a whole desktop took as many seconds as its viewers' loads laid end to end. Replay is structure-first now: each open hands back its pane id synchronously (a new `onOpen` on `image_open`), the whole arrangement is built in one pass, and the slow parts (a series' header read, a query) load in parallel behind the frames. The `wait_until` polling and fixed `sleep`s are gone; saved view state lands on the viewer's own completion; the domain switch calls `domain_enter` directly (synchronous) so its orphan sweep can't dispose the panes opened after it. A viewer-plus-browser desktop's frames now return in ~90-250 ms (were seconds), geometry unchanged. This is also the substrate the shared-session collaboration layer needs.
- 66ecf22: A zoomed console sits inside the viewport. Its height was a constant measured from the screen while it still began below the header's gap, so it ran past the foot: the workspace showed under it in a band and the page outgrew the viewport, which could carry the console's own top frame above the fold. The workspace now steps off stage for the zoom and the console takes what is left of the column.
- 2d52827: The contrast audit is a gate: the smoke suite now measures the frame's type against WCAG 2.1 AA on the live surface in all five schemes, compositing every translucent layer between the type and its ground. It found three defects the written audit had missed — the STALE readout at 1.38:1, the SIZE cap at 4.42:1, and PHAROS keeping the navy MEDICAL was lightened away from — and all three are fixed.
- 5d4bb4d: The browser's row control is the kind's glyph: the console's folder, file or cog in a capsule of its console colour when the row opens, bare when it opens nothing. The words OPEN and UP are gone from file listings, and `..` is a directory row wearing the folder with its name shown. PACS keeps OPEN / CLOSE on its folds.
- 6d8a595: The graph is the form. In a catalogue bound to an input, opening a plugin dives straight into its one node, and the dive's parameters are VALUE cells writing their flags into the run strip's line as typed (booleans bare, a hand edit standing). RUN rides the graph's frame. A pipeline node dives as `title · @id` editing `--<node>.<param>`; off a node it is refused by name, since the kernel runs a pipeline only on one.
- 3f45362: The feed roster settles itself. It asked a flex-laid-out element whether it was `block`, so it never re-asked the session: a finished run read RUNNING forever, a cwd inside a feed painted its graph over the roster, and an arriving feed that was not listed prompted no look. The roster now holds its own shown state and re-asks every ten seconds while a listed feed is live, falling back to a minute once every row is terminal.
- b329170: The runs roster's verbs live in the frame too: a row's OPEN enters the feed, its body selects it and puts SHARE / DELETE and the grant readout in the roster's own frame, and the in-row track is gone. The listing façade now mints the row zone itself into whatever mode frame frames a listing's field, so no pane declares one and no template carries a span for it.
- 3f96d86: The pipeline cycler's seed `ls /bin` at boot is no longer observed by the panes, and the surface lists the session's working directory once on attach, so a browser following the session opens where the session is rather than in `/bin`.
- 2080342: A PACS series row's verbs now carry a persistent lit hue when their result is on this surface's stage: IMAGE lit when a viewer regarding the series is open, DIR when a browser on its folder is, GATHER when the series is in the cohort (PULL stays plain). The state is derived from the live panes (kind + regard address), recomputed on every stage change and toggled on the rendered rows in place, so the listing never re-renders. Because it is derived it is honest across a close and free on restore — the replayed intents recreate the panes, the bus reflects them, the verbs light — so scrolling the series list after a restore traces what was visualised and DIRed. One engaged hue reads across the pills (the deep fill #579 gave a press, now also the persistent selected state), clearing WCAG AA. Scoped to the local surface.
- 7126bca: Dismissing the page header expands the body to fill — but zooming a pane while the header was already away slid the pane up twice (the header-away slide and the zoom slide both applied), carrying its top frame and controls off the top of the page. Zoom now owns the presentation: it sets the away state aside for the duration and restores it on unzoom, so a zoom from away runs the same geometry as a zoom from a shown header. The slide distance is read from the header's last rested height, since clearing the away state leaves the header mid-slide and unmeasurable.

## 0.8.0

### Minor Changes

- 7ca8d04: The image field keeps its shape, the probe reads live, a stack fills before it turns, and the overlay counts. Opening the mode frame narrowed the field and the canvas was stretched by CSS into it, squeezing the image and stranding every measurement; the engine now resizes with the field and keeps its camera, so the pixels keep their shape and the annotations stay on the anatomy. PROBE was the library's ring-and-nothing; it is now a live readout at the foot of the field of position, slice and value under the pointer, leaving nothing behind. A stack no longer scrolls in pieces: after the first slice the rest are counted in (`LOADING n OF m` on the bar, `READING SLICES n / m · nn%` on the field) and the wheel is honoured only once the stack is whole; over the 256 MB guard the first slice shows, the bar reads `SERIES <size> · LOAD FOR STACK`, and LOAD fetches the rest. The header overlay leads with `SLICE n OF m` and follows the wheel.
- 67f5fd5: A link group that leaves the stage is now dormant, not destroyed. A gutter domain switch disposed every non-primary pane permanently, which is the "lost panes" defect — nothing to return to. The orphan sweep now first snapshots each leaving group into a dormant set (`app/dormant.ts`): the series or volume it regarded (its stable id), the image view state (layout, slice, window/level, colormap, ghost — now exposed through `state_get`), the member kinds, and a viewer thumbnail. The set is LRU-capped (24), forgotten only by an explicit dismiss, and persisted to the surface's localStorage, rehydrated dormant on reload. No visible surface yet; the PANES-06 domain that shows and restores these follows in the next slice.
- 9cf2ea2: `image <path>`'s text reflection now carries a thumbnail of the middle slice, so a TTY sharing the session shows the picture, not only the facts. The kernel reads the slice's pixels (`dicomSlice_gray` in salsa, uncompressed transfer syntaxes via dcmjs), window/levels to 8-bit with MONOCHROME1 inverted, and box-downsamples to a cell grid; brasa renders it as an ASCII ramp on any pipe or ANSI truecolour half-blocks (`▀`) on a colour terminal. Colour is a new declared surface capability: ARGUS declares it (its DOM console renders ANSI), chell reads its own terminal through chalk, a bare pipe gets the ramp. Compressed pixels say so in one line rather than pulling a codec into the kernel; an unreadable slice leaves the facts and no picture. The ASCII ramp is always the floor.
- d133ef6: `image <path>` is a kernel command, not a surface verb. A new brasa builtin resolves what a path is — a DICOM series folder, a study, a `.dcm`, or a NIfTI/MGZ volume — and emits a typed `image.view` intent (schema and `IMAGE_MODEL_KINDS` in `@fnndsc/menu`) that every surface renders in its own way: ARGUS opens a rendered pane from the intent, a TTY prints the reflection the command renders (for a series, the same facts `dcm series` shows). So the same `image ~/uploads/sag-anon` works from a browser and from a terminal sharing one CALYPSO session. The surface keeps only the subverbs that drive a pane already on the field (`image layout|slice|wl|colormap|save|tags|load|guard|ghost`), declared shared so `image <path>`, `image --help`, and `image` alone fall through to the session; help lives in the kernel's registry. Opening an image no longer drifts into a surface-only verb.
- c70e11e: A landed series says where it was filed, and the image pane answers the press at once. A retrieve is confirmed by count and filed by CUBE a beat later, so the pull's "done" never knew the folder and a surface offering IMAGE on the row waited for the next query. The progress message now carries an optional `path`, `pull` resolves each landed series' folder before its channel closes and says it on the same channel, and the ARGUS PACS row takes the folder from the landing: IMAGE appears the moment the pull says the series is home. In the same breath, `image <path>` puts the pane on stage before the kernel is asked, with `OPENING <name>` on the field and on the bar, so a header read that takes seconds is never seconds of nothing; what could not open is named on the field, and counted loads say their percentage beside the count.
- aa486c5: DIR: a PACS series row can open the series' own CFS folder as a file browser, beside GATHER / IMAGE / PULL and under the same gate as IMAGE (`inCube && folderKnown`) — DIR and IMAGE are two faces of a landed series, one drawn and one listed. The browser opens joined to the series' group: a viewer already on stage for the series lends its group, so viewer and browser are one restorable group; otherwise the browser anchors the group on the folder. A browser already showing the folder is reused. Completes pane-group restoration.
- a29635a: PANES-06: the groups you moved away from, as cards to bring back. The inert COMPUTE-06 gutter slot is now a full-workspace domain that draws the dormant set as a grid of cards — one per group, with the viewer's thumbnail, a label from the anchor, and a badge per member. Pressing a card restores the whole group onto the stage at its saved view state (layout, slice, window/level, colormap, ghost) and reopens its tags member; the small DISMISS forgets it. Opening PANES sends the current group dormant (free and recoverable — it becomes a card too). It is a domain, not a floating overlay, keeping the gutter's one interaction grammar. This is the visible face of pane-group restoration; the scrollback-replay interaction on reattach remains to be reconciled.
- 5ed1785: A new SLAB layout: a crisp acquisition slice sweeping through a ghost of the volume. The slice is the real DICOM image at its true depth, windowed by the pane's W/L; the rest is a faint volume render (`image ghost <0..1>|off`). The wheel sweeps the slice, left-drag rotates, the bar reads `SLAB · z n / m`. It is the one layout that drives its own vtk render window rather than a Cornerstone viewport, because a vtkImageSlice composited into a Cornerstone VOLUME_3D viewport crashes that viewport's z-buffer pass in the pane while the same actors compose fine in a plain vtk renderer. DICOM series only for now; a niivue path for NIfTI/MGZ comes later.

### Patch Changes

- 7892529: The 3D layout renders when reached from MPR, not only when reached from a single stack. The volume is cached under the engine's id, so the MPR build loaded it there and a following 3D build got the already-loaded volume back with no streaming events to first render on — a black field, the operator's "select 3D, nada", seen only from MPR because a first 3D built the volume itself. The volume is now purged before each build so every layout renders as the first, and the 3D camera is framed explicitly rather than left to load events.
- a24d813: The look-fingerprint now sees what draws the frame. It read elements only, so every `::before` and `::after` was outside it — and the clean-room rebuild had dropped seven of them while both canons scored zero differences. Four more omissions named themselves the moment it was widened: the spur and the bite carried by the long block of each band are back. The record covers each element and both its pseudo-elements across 71 properties, including `content`, `background-image`, `clip-path`, `mask-image` and `filter`, with every animation stopped first so it measures the stylesheet and not the moment.
- de4dac8: The console input is regular weight, not bold — it smeared at that size and read as out of focus. And the voice can be the original TheLCARS.com beeps again: `scripts/sounds_import.mjs` materializes them from the operator's own LCARS-26.zip into `public/sounds/` (gitignored, because the template's EULA forbids redistribution), and each sound prefers the original `.mp3` with the committed synthesised `.wav` as the fallback, so a clone without the zip still has a voice. Sounds moved to `public/` so the browser can fall from one source to the next.
- 26eaf6a: Every colour pairing that carries type now clears WCAG 2.1 AA, in all five schemes. Three defects: the clinical navy carried black 22px type at 2.35:1 where the bar is 3:1, and it is the default scheme; the inert gutter blocks faded ground and label together and reached 1.36:1, so they now invert instead of fading; and the about-face telemetry caps, small enough to be held to 4.5:1, invert under the clinical schemes only. Measured per theme in `docs/WCAG-AA.adoc`.
- b6d0264: The gutter's elbow is a cut corner again. FILES-01 sweeps its top-left away over a coloured gutter, and the black mask that made the sweep read as a corner rather than as an arc painted on a rectangle was lost when the frame was rebuilt clean-room. The mask is back, sized to the radius it hides rather than to a fixed height, and both the corner and the mask now take the same `--elbow-radius`. PHAROS cuts no corner and so declares no mask.
- 7b5a7b9: The elbow's inner half is back in both panes. The bar met the gutter in a hard T where the frame had always turned: the clean-room rebuild kept the gutter block's swept outer corner and dropped the fillet that turns the bar into it. It is two pseudo-elements in one square — a hard-split diagonal laying the colour, a square of page over it with one corner rounded away — and with animations frozen the joint now matches the old frame pixel for pixel on every scheme.
- 6990c3a: LOWER DECKS has its palette again. It is the scheme selected by removing `data-theme`, so its seven colours have to sit on the bare root; they used to arrive with the imported stylesheet, and when that stopped shipping the scheme rendered black — every block drawn, every colour resolving to nothing. The seven are seated, which also restores the four state hues derived from them, and the four named schemes are unchanged to the property.
- b4689e2: A viewer opened from PACS is now its series' link group, not an anonymous loner. The PACS open path spawned the viewer with no host group, so the pane drawer could not reach it and a second IMAGE on the same series spawned a duplicate viewer. It now anchors the viewer's own group on the series it shows, so the group is that series' group: the drawer reaches it and a viewer already on stage for the same series is reused. A viewer opened from a pane that already has a group (a files row) is unchanged. Foundation for pane-group restoration.
- 0215547: PHAROS speaks in lower case. The imported look sets every label in caps; PHAROS sets its own in lower, the same move as swapping the face carried to the letters. The frame may re-case its own words, the session's words never: listing cells, console lines, typed fields, a pipeline's title and the footer's attribution all keep the case they arrived in. LCARS is untouched.
- bf4c118: The RUNNING count clears when a pull ends, and the console echoes the query and retrieve a pane runs. A pull reported each series under `pull:<uid>` and closed the operation under `pull:` with no id, and a per-series retrieve ends in its `status`, not its `phase`, so "1 RUNNING" sat forever; the reconciler now clears an item on a terminal status and clears every key an operation owns when it completes or fails (pure, unit-tested; the same fix in the console cascade). And a query or retrieve fired from a pane button is echoed into the console as the command line it is — the transcript is the whole story of the session, not only of what was typed — then run silently so a long retrieve never locks the prompt; the incidental probes stay silent.
- 887c815: The join at every pane's top right is round at every phase of the breath, and the caps clear the elbow's fillet. The strip started at the frame's top beneath the elbow with a square corner and breathed while the elbow did not, so its corner showed past the elbow's 22px arc on every swing and merged into a square at unity; it now wears the elbow's radius. The elbow's 36px reach into the field is declared once as `--elbow-clear` and every roster grid keeps it clear on the right, so a caps row no longer loses its last cap's corner to the fillet. Both canons re-recorded.
- 8a4ddc8: The frame tools work on the layout they belong to. Zoom and pan did nothing in 3D and probe and measure did nothing on MPR, because the tool was never added to that layout's group and the button threw; every layout now declares which tools it offers, the panel dims and disables the rest, and the bindings passivate before they rebind (Cornerstone's setToolActive adds a mouse binding rather than moving it, which is why PAN lit and did nothing). In 3D, rotate, zoom and pan ride the three mouse buttons and the ZOOM/PAN blocks move one to the primary drag. In MPR the crosshair rests on the primary, a pointer tool takes it and clicking the lit block hands it back; the probe reads the volume the plane samples, and length and angle draw on a plane. Also lands the runningReconcile unit test dropped from the previous change by `git add -u`.
- Updated dependencies [9cf2ea2]
- Updated dependencies [d133ef6]
- Updated dependencies [c70e11e]
  - @fnndsc/menu@0.9.0

## 0.7.2

### Patch Changes

- 5ca4b39: Republished with its bundle. Both 0.7.0 and 0.7.1 went to npm carrying two files and no `dist/`, because both were published by hand from a checkout where the bundle had never been built — `dist/` is gitignored, so it exists only where someone has run the build. Neither the `files` field nor npm's ignore-file precedence was ever at fault. This release goes through CI, which builds before it publishes.

## 0.7.1

### Patch Changes

- 80127b4: The published package carries its bundle. `@fnndsc/argus@0.7.0` went to npm with two files and no `dist/`: with no `.npmignore`, npm falls back to `.gitignore` when deciding what a tarball carries, and this app's `.gitignore` lists `dist/` — the very thing the package exists to ship. An `.npmignore` now stops that fallback, so `files: ["dist"]` is the only thing deciding. The tarball goes from 2 files to 46, and a daemon that resolves the installed package finds an `index.html` to serve.

## 0.7.0

### Minor Changes

- c601a42: ARGUS is published, and a released install now serves it. `@fnndsc/argus` ships its built bundle, calypso depends on it, and the daemon's web-root search ends by resolving the installed package — so `npm install -g @fnndsc/chell` followed by `chell --daemon` prints a URL a browser can open, where before it printed only a WebSocket address. The unused `@fnndsc/calypso` dependency is dropped from argus, whose browser code imports only the wire contract.
- 3660509: ARGUS carries its own font and its own voice, and needs nothing downloaded. The typeface is Antonio, vendored under the SIL Open Font License — it is the Antonio Project's, and TheLCARS.com's template only ever carried a copy — and the four sounds are synthesised by `scripts/sounds_make.mjs` rather than borrowed. With the frame already written from ARGUS's own canon, nothing is left that the template supplied: `theme_ensure.mjs`, the gitignored theme directory and the build's materialization step are all gone, and there is no stand-in to degrade to. Both themes verified identical after every step. The attribution to TheLCARS.com stays.
- c0e92f7: ARGUS's page frame is its own. The shell, the left gutter, the bands, the right frame and the base element rules are now written in `argus.css` from `tests/smoke/canon/lcars.json` — the computed style of ARGUS's own rendered page — and TheLCARS.com's stylesheet is no longer imported. Nothing was transcribed from the template's source; the provenance is measurement of our own surface. The look is unchanged and provably so: identical across 275 elements and 55 properties under both LCARS and PHAROS, and identical again with the template's file emptied. The operator's own `LCARS-26.zip` still supplies the typeface, which the frame names and does without when it is absent.

## 0.6.4

### Patch Changes

- 1d29bf1: Clickable LCARS chrome breathes so it can be told apart from chrome that only decorates, and the closed spine — a control, at 8px a hairline that happened to be clickable — is twice as wide. The first pulse swung 16 percent and the operator could not see it: on a saturated block a small one-sided lift is no change worth noticing, so the swing now goes both ways from the resting colour, and the spine swings further still because area is what makes brightness readable. Reduced motion turns all of it off.

## 0.6.3

### Patch Changes

- d9e67a5: The image pane says what it is doing, and a dive that opens nothing no longer strands the diver. Loading a series or building a volume now draws a progress notice on the field itself, the field is cleared before the wait rather than after it, and each layout has its own lit control instead of one pill that cycled. An OVERLAY control writes the patient, record number, accession, series, date and age on the image, off by default. In the DAG pane, a dive whose overlay declines now flies the camera back out and says why, a ghost overlay record is dropped rather than believed, and Escape leaves a node from anywhere.
- Updated dependencies [4af65f4]
  - @fnndsc/calypso@0.13.2

## 0.6.2

### Patch Changes

- Updated dependencies [7c793ad]
- Updated dependencies [af2df66]
  - @fnndsc/menu@0.8.0
  - @fnndsc/calypso@0.13.1

## 0.6.1

### Patch Changes

- Updated dependencies [89d3287]
- Updated dependencies [9c320a0]
- Updated dependencies [d89e31b]
  - @fnndsc/calypso@0.12.0
  - @fnndsc/menu@0.7.0

## 0.6.0

### Minor Changes

- 49634f2: feat(argus): LANE, BEAT and CUBE rows on the ARGUS WEB face, and an ETA on every feed walk of the INDEX instrument
- 2545ffa: feat(argus): the RUNNING row on the ARGUS WEB face, whose ERRORED figure opens the runs roster filtered to the feeds with errored jobs — a readout that acts, and says so

### Patch Changes

- Updated dependencies [49634f2]
- Updated dependencies [49634f2]
- Updated dependencies [2545ffa]
- Updated dependencies [2545ffa]
  - @fnndsc/calypso@0.11.0
  - @fnndsc/menu@0.6.0

## 0.5.0

### Minor Changes

- 6cd5ab1: feat(argus): the DAG pane shows a cold feed's walk in place — INDEXING FEED n with the live count from the prompt, FAILED with REFRESH retrying — and opens the feed's watch on the pending answer so the graph lands without a re-ask
- 57ba039: feat(argus): the INDEX instrument — index movement read on the header's resting face: a quiet index reads CURRENT with what it holds, the global sweep rides that row with a bar, a feed's walk takes a row of its own with a bar that follows the count (FAILED where it stopped), arrivals a third, and a failed warm-up step keeps the row red with the steps named
- 98ab832: feat(argus): the status line reads ROSTER WALK / ROSTER DELTA and the INDEX instrument shows a ROSTER row while the roster syncs off the lane

### Patch Changes

- Updated dependencies [6cd5ab1]
- Updated dependencies [57ba039]
- Updated dependencies [98ab832]
  - @fnndsc/menu@0.5.0
  - @fnndsc/calypso@0.10.2

## 0.4.0

### Minor Changes

- 964a847: feat(argus): PHAROS, the house visual language, as a theme — the lighthouse, flat, on the medical colours; the imported look stays the default

  The theme pill gains PHAROS after the four imported schemes. Its shapes are drawn on the existing frame with `clip-path`, radius and one flat band, so no element's box moves: stone (flat colour, lit band, black joint), cut (a 45° facet on each gutter stone's outer corner and small on every cap, capsule and pill), inset (the focused pane's gutter stone tucks in from the outer edge, and swaps when focus moves), lens (the one curve, a Fresnel lens round a breathing lamp at the header stone's foot), flank (the outer silhouette rounded at its two corners behind a course-blue wall), course (bars ending in a point, square junctions, the gallery rail along the header). PHAROS wears the MEDICAL scheme's seven colours in this slice; the state hues derive from them as for every scheme. Chakra Petch and JetBrains Mono are vendored under the OFL. The layout now declares the focused pane on the body as `data-focus`. The root attribute is renamed `data-theme` (a remembered `argus-lcars` choice migrates), and the font names the stylesheet repeated twenty-seven times become two tokens a theme can swap. Defined in `docs/pharos.adoc`, a work in progress.

### Patch Changes

- 3bf392e: chore(argus): a component names no theme — `a-component-names-no-theme` fails CI when the listing façade's source or the component reference names LCARS. A component speaks its own vocabulary and takes its colour as tokens; the doctrine is where the theme is named.

## 0.3.0

### Minor Changes

- 22f300d: feat: the runs roster declares its listing (#428, S3)

  The runs roster is the second pane converted to the `Listing` façade. The order, the host, the chrome lookups, the filter block, the `argus:roster` parse, the action track, the indication model and the readout leave the pane; what remains is a declaration and `rows_set`, with two-line forwarders under the names the surface already calls.

  The roster takes the expanse rule as it converts: PROGRESS is the `1fr` expanse right after TITLE (now a fixed track), the trailing facts follow. The façade refuses a content-sized track at construction — `auto`, `minmax(0, …)`, the content keywords — since on a per-row grid such a track sizes per row and jogs every column after it. The roster's hand-typed `--roster-cols` leaves the stylesheet, with it the last place a cell count could disagree with the track list.

- 57c6815: feat: PACS declares its three levels into the listing façade (#428, S4)

  The last conversion. Patient over study over series is one declaration: a child declared beneath a child, each level with its own traits and tracks, its verbs on every row, one filter read down the levels, one sort naming its level. Three orders, a host, two expansion sets, two render methods and the state line leave the pane.

  The façade gained what the conversion needed: a group wrapping a row with the level it heads, a depth on every level, programmatic opening, a note for an answer with nothing in it, and a level's template for the form that stands on it. The last four hand-typed track lists leave the stylesheet, and the lint's one allowance expires with them: no pane composes a listing by hand, and CI fails one that tries.

### Patch Changes

- 4da6ea7: chore(argus): reaching past the Listing façade is the violation (#428, S5)

  `listing-is-one-abstraction` now fails the gate for a pane that builds a `RosterOrder` or `ListingHost`, calls the row or capsule builders, imports the order or the host, or spells `--roster-cols` by hand in the stylesheet. The PACS pane is the one named allowance, printed as debt on every run until S4 converts it. The dead grid rules the converted panes left behind are gone; the grid-source law reads the façade's `.listing-row` in their place.

- f6f850a: fix(argus): the PACS progress bar spans the middle and lines up level over level

  The series level was designed with its bar beside the description; the patient level and the reshaped study level then put PROGRESS after every fact, at the far right, each level on a grid of its own — the patient bar began 277 px left of the study's. And the study grid's content-sized tracks (`minmax(0, 13em)`) narrowed per row, so a short name jogged every column after it for that row alone.

  At every level the columns now read identity, description, PROGRESS as the one `1fr` expanse, then the trailing facts, then the verbs. Every other track is a fixed length. The four leading tracks are the same widths on the patient and study grids and the series description is widened to meet them, so the bars begin at one x on all three levels; the patient row takes the same font size as its caps, since the tracks are in em. The query form follows the study grid: the provenance readout stands over PROGRESS, the QUERY control in the verbs column.

## 0.2.0

### Minor Changes

- 436afa2: feat: the files browser declares its listing (#428, S2)

  The files browser is the first pane converted to the `Listing` façade. Everything it used to assemble by hand — the order, the host, the chrome lookups, the filter block, the strip observer, the `argus:roster` parse, the action track, the indication model, the readout and the selection — is now a declaration: traits carrying their own grid tracks, a key, chrome by prefix, the row verbs, the selection, and a state composer that prepends CWD and STALE to the façade's parts. The pane keeps what a browser has beyond a listing: the card and preview projections as a painter, the cwd binding, the stale readout, and the content views.

  `--roster-cols` for the files body leaves the stylesheet — it is computed from the traits and written on the mount — so the grid can no longer be miscounted, and the node overlay browser, which declares no verbs, no longer reserves an action-track column it never fills. No behaviour changes: the browser's smoke scenarios pass together, unchanged but for one selector that now reads the façade's `.listing-selected` in place of the pane's old class.

- 6699b8c: feat: the listing is declared into, not wired up (#428, S1)

  Three panes assembled the same listing by hand — order, host, chrome lookups, filter block, strip observer, the `argus:roster` parse — and after the browser and the roster gained their verbs each had also added an action track, an indication model, a readout and (in one) a selection by hand, in two spellings. It cost something: the grid gained a track and the `..` row kept its old cell count, and a row one cell short shifts every cell after it into the wrong column.

  `Listing<T>` in `features/roster/listing.ts` is that composition owned once. A pane declares its traits (each carrying its own grid track), its key, its chrome by root and prefix, and what a row may do; the façade computes the grid template, writes `--roster-cols`, blanks the caps over leading ornaments, reserves the action track on every row and fills it on indication. Declared actions mint the track and split click from double-click; no actions means no track and one click. `rows_set` names the field, so a selection survives a filter and a re-listing and clears on navigation. Blocks carry an optional lead row outside the order, a painter may draw a block as cards, a state composer lets a pane prepend its own words, and a child level mints its caps per open group and reads one filter down the levels.

  Additive: `ListingTrait` gains optional `width` and `capped`; `RosterOrder` and `ListingHost` keep their signatures; no pane is converted in this slice. The app gains its first DOM unit tests (jsdom), which prove that every row holds exactly as many cells as the grid has tracks.

### Patch Changes

- Updated dependencies [53a736f]
  - @fnndsc/calypso@0.10.1

## 0.1.0

### Minor Changes

- da15f3b: feat(argus): the surface can be asked

  argus refused every question the session put to it — `the argus surface cannot answer prompts`, with `hiddenInput: false` as the stated reason. So `sudo` dead-ended in the web surface, a confirmation dead-ended, and no control could ask for a value the operator had not already typed.

  It answers now, in the **console**: where the session speaks, and where the scrollback keeps what was asked, so an operator can look back at the question as well as the answer.

  - **`text`** takes an inline line.
  - **`secret`** masks the field and enters the transcript as dots — never its text, never its length — which is what lets `hiddenInput: true` be declared honestly.
  - **`confirm`** puts YES and NO capsules beside the question, because a control that reads as what it does beats a letter an operator has to know to type. Typing `y` still works for a hand already on the keys.
  - **`path`** is answered here too for now, with its suggestion offered so answering is a rename rather than a whole path typed out. The errand that walks a browser for it is the next slice; until then a location is answerable rather than refused.

  A question outranks the command line while it is open: an answer is never dispatched as a line, and a queued line never jumps ahead of it. **Esc abandons**, which is an answer of its own — the command is told, and reports what it did not do.

  Two asks that never travelled were routed through the surface while here. `rm -i` built its own readline against `process.stdin`, so under a daemon its confirmation was put to whoever started the daemon rather than to the operator who typed the command — they would have waited forever for a question asked of somebody else's terminal. `upload`'s confirmation was untyped, and is now a yes/no like the download's.

  Verified live: `sudo` in argus asks for an administrator username, masks the password, leaks nothing to the transcript, and abandons cleanly. Law `a-question-is-answered-where-the-session-speaks`, smoke-enforced.

- 78d85ae: feat(argus): a location is asked for by borrowing a browser

  An ask is never a box. A `path` question opens the instrument that already shows that space: a **new** files pane beside the pane that asked — never an existing browser, since hijacking one loses the operator's place — anchored where the ask said, closing when the errand ends either way.

  Its controls ride a bar of its own across the top of the pane: the question as a caption, the composed path as an editable field, **MKDIR** for a folder that does not exist yet, and one verb that commits, reading the word the kernel sent (`EXPORT HERE`). The grill had put those on the mode frame; building it showed why they cannot live there — the frame is a narrow rail against the spine, right for a column of capsules and hopeless for a caption and a path, and it answers to what the _field_ holds, which an errand does not change.

  Three defects the live run turned up, each fixed here:

  - **The errand opened an empty browser, forever.** The daemon runs commands one at a time, so the listing that would answer the question queued behind the command that asked it: the answer waiting on the browsing, the browsing waiting on the answer. An instrument command now runs **beside** a command waiting on a question — the natural twin of the rule that an instrument may never ask. A pane's own read neither asks nor waits, and the daemon saves and restores the executing command rather than clearing it, so the outer command's output still finds its way home.
  - **The errand split beside the focused pane**, which can be one the current preset does not hold. A split beside a pane that is not in the tree fails silently, and an errand that never opens is a question asked of nobody. The host is now a leaf that is actually on stage.
  - **The anchor could be somewhere nothing can be written.** A session sitting in `/bin` or `/proc` is browsing a provider, not standing where a file lands, so the ask falls back to home rather than offering a destination that is refused the moment it is committed.

  Law `an-ask-borrows-an-instrument`, smoke-enforced. Two consecutive full smoke runs, 103 checks.

- 02ef648: feat: a write is checked before it happens, and says what it did

  A chooser can hand a write a place that cannot be used, so `--csv-to` stopped trusting the path it is given:

  - **A provider path is refused by name.** `/net/pacs/x.csv` is somewhere to browse, not somewhere a file lands, and CUBE's own refusal talks about an upload, which says nothing about why.
  - **A missing folder is made, and said** — a directory appearing without a word is the silent side effect this replaces. argus's EXPORT CSV no longer runs `mkdir ~/audits` behind the operator's back; it lowers to `--csv-to` with no value, so the destination is asked for.
  - **An existing table is never overwritten in silence.** It takes `--force`, and the replacement is reported.
  - **The pane states the path** the kernel reported writing, rather than leaving it to the console alone.

  Three things the live run turned up that no mock would have shown:

  - **`files_listAll` answers null for an empty folder AND for one that is not there**, so existence can never be inferred from it. Doing so reported a folder "made" that already existed, and a file "already there" in a folder that did not exist at all. Existence is asked of `files_path_isDirectory` now.
  - **CUBE answers a re-upload over a path it already holds with a 500, thrown.** An unhandled throw in a builtin does not stop at the command: under a daemon it takes the process, and every surface attached to it. The write is wrapped — a store's bad day is a refusal, not an outage.
  - **Deletion is asynchronous**, so removing a file and writing in the same breath races the store and answers 500 again — with the operator's old file already gone. `--force` now removes, waits for the path to stop resolving, writes, and confirms by listing afterwards, because a write reported without confirmation was seen to leave nothing behind.

  Both CUBE behaviours are recorded in `docs/CUBE-gaps.adoc`, with what the API could offer instead.

- 671b188: feat(argus): a control lives where it acts — the browser's drawer is sorted

  The browser's drawer held three scopes in one costume: FOLLOW CWD and ROOT HERE, which say what the pane is bound to; HOME and BACK, which move where the field points; and DOWNLOAD and DELETE, which act on a row. Six capsules on one strip, with nothing to tell an operator which of them would act on what.

  They are sorted now, and nothing new was added while sorting them.

  - **Binding joins the binding group**, beside LINKED FS, because what the next split creates and what this browser follows are the same kind of sentence. The pair reads as a radio, since a browser either follows the session or holds its place, and it reads back whatever changed the binding — the drawer, the language, or a split born rooted.
  - **HOME and BACK move to the mode frame**, the thing that answers to the field. They stand down while a diagram holds it: a graph is not a listing and has no home to go to.
  - **DOWNLOAD and DELETE leave the drawer.** The intents stay: they are host capabilities now, which the console language presses today and a row's own action track presses next, so neither control has to know where the other one is.

  What is left is two groups and a shorter sentence: shape the tile, bind a neighbour.

  Law `a-control-lives-where-it-acts` in `docs/aegis.adoc`, with a smoke scenario that finds each verb in its new home, finds the drawer with two groups, and walks a rooted browser home, into a folder, and back.

- ba1e5b4: feat: a PACS answer can be written as a table a spreadsheet reads

  `--csv` renders the answer; `--csv-to <cfs-path>` writes it into ChRIS storage; argus's EXPORT CSV lowers visibly to the second, as GATHER's SAVE already lowers, so the operator reads the command that ran.

  Two flags rather than one with an optional value: `--csv PatientID:1234` cannot tell a destination from a query expression, and guessing wrong writes a file named after a patient.

  **Why a CFS destination exists.** A local terminal needs none — `--csv > audit.csv` writes the operator's own disk, because engine and operator share a filesystem. A detached surface does not: the engine runs on the daemon's host, so a redirect lands on somebody else's machine (#415, where `>` also turns out to bypass the `engineFilesystem` capability built to prevent exactly that). A cohort's MRNs and study descriptions stay inside ChRIS, and the file browser or `download` retrieves them.

  **The table's shape carries the level above's doctrine**: a row per study, and a row for every patient that owns none. A table built from studies alone would silently drop the misses, which are what an audit is usually asking about. `ANSWERED` carries an ISO timestamp rather than `3 MONTHS AGO` — a spreadsheet sorts dates; a phrase is for a human glance.

  Every cell is quoted and embedded quotes doubled, the rule chili's `--csv` has always followed, now stated as a function rather than left inside a handler nothing else can call — so a study description like `MRI BRAIN, W/ AND W/O "GAD"` survives the trip.

- b5b0c8f: feat(argus): the MRN is the outermost level, and a miss is an answer

  The PACS listing gained its patient level — always, not only when a cohort was asked. Every patient asked gets a row, hits and misses alike, because the MRNs that come _back_ are by definition the ones with imaging, which makes the answer an operator usually wants — which of these two hundred have none — the invisible half of the result.

  Three states, distinguishable at a glance: a hit reads its counts, a miss reads `0` with a dim track, and a row nothing could be asked of reads `UNASKED` in the mars hue, its reason on the title — never a zero, because a zero says the PACS answered, which is the one thing a timeout did not do. The pane's bar carries all three as `FOUND 2 · NONE 2 · UNASKED 0`, derived from the rows so the summary cannot disagree with what is on screen.

  **ANSWERED is a column.** A fan-out replays some rows and troubles the PACS for others, so provenance is per row; sorting on it lifts the stale rows to the top, and a row with no answer sorts to the far end rather than pretending to be old.

  **Progress sums at this level too** — every series under a patient, added and never averaged — and a level holding one row opens itself at every level, so an accession query still costs no gesture while a cohort arrives folded.

  Two things the live run settled:

  - The FILTER pill read the _study_ order's strip while toggling the outermost one, so it reported OFF with the strip standing open.
  - The study level is not indented. The form's DATE, ACCESSION and MODALITY fields stand over the study caps, and an indent pushed those columns 26px out from under the fields that fill them; the nesting is said by an inset shadow, which costs no horizontal space.

  Law `a-set-says-what-became-of-every-member`, smoke-enforced (`SMOKE_PACS_COHORT`), alongside five new scenarios over a live cohort.

- a245b5f: feat: choosing which PACS to ask is a strip you pick from, never a sweep

  SERVER became a column of the study listing, and the law that places a form's fields put its control there with no separate decision to make: the cell stands in SERVER's column, wearing the form's own label.

  It is a **state readout you press** — `PACSDCM`, `PACSDCM +2` — that unfolds a strip of segments beneath the form, one per registered server, lit when included; the field's touch or Esc retracts it, the same retraction grammar the mode frames already use. Not a dropdown: LCARS has no popup layer and should not grow one, since a floating menu is exactly the window chrome this grammar rejects — and a strip of the pane's own width carries thirteen servers where a grid track could not carry three.

  **There is no ALL, and there will not be one.** Thirteen registrations of unknown liveness would mean thousands of C-FINDs mostly into the void. A fan-out is always something the operator named.

  **One chosen is a context; several is a query.** One lowers to a visible `pacs connect`, so the session moves and the linked terminal's prompt follows. Several lowers to `--pacsserver a,b` in the editable line and moves nothing. The prompt changing, or not, is the honest tell.

  **The list comes from the kernel, not from CUBE.** `pacs list` now carries a `pacs.servers` model beside the text it always printed — id, identifier, and which one the session is on. A surface asking CUBE itself would be reading a different CUBE from the one its commands run against. Liveness is deliberately absent: CUBE registers servers, it does not test them, and a field that looked like health would be a claim nobody checked.

  Two things found live: the PACS pane's own commands had no way back to it — the DAG pane's already did — so `pacs list` answered into the void; and the document's retraction listener closed the strip with the very press that opened it.

  Law `a-server-is-named-never-swept`, smoke-enforced.

- 9e2a9dd: feat: a verb that acts on the place rides the frame — MKDIR and UPLOAD

  Two verbs act on the PLACE the field holds rather than on any row, so they ride the field's own frame beside HOME and BACK, and they appear on a browser's frame and nowhere else — there is no directory to make in a list of feeds.

  **MKDIR** asks for a name in the console and makes it where the field points, not where the session's cwd happens to be: a rooted browser is showing a place of its own, and a verb that acted on the session's place instead would make the folder somewhere the operator is not looking.

  **UPLOAD** is the verb this surface could not previously speak at all. `upload` reaches the daemon's disk, which a browser has never seen. So the operator's own picker chooses the file, and the bytes travel over the daemon's `/vfs` route — now answering `POST` as well as `GET` — where the **engine** writes them through the kernel. No surface talks to CUBE, the same attach token gates the write as gates the read, and the body is capped. The console keeps the account, because a gesture the surface performs itself still owes the transcript what it did.

  New seam: `Engine.file_write(path, bytes)`, the twin of `file_read`. It writes through salsa's own create and **invalidates the listing it changed**, as every writing builtin does — without that the browser asks for the folder again and is served the folder as it was before the delivery, which reads as an upload that silently did nothing.

- 801a41a: feat(argus): a plugin is the one-node case, not a wall of text

  `/bin` held two kinds of thing that behaved like two applications. A pipeline was a picture you could open; a plugin was prose you scrolled — the wall of scraped text the operator called exhausting.

  A plugin is now the graph with one node in it, and there is no third rendering:

  - **preview** — its card carries that node, drawn by the shared ranked layout a pipeline's card uses. It costs no fetch: a plugin is one node whatever it declares, where the card used to spend a `cat` per entry to print a paragraph.
  - **detail** — the same stage with the same mode frame, so PULSE, RANKED/MOLECULE and 2D/3D act on it as on any graph.
  - **immerse** — its node opens as its parameters, flag on the left and what the flag takes on the right, from the `plugin.info` model.

  A pipeline node reads out the arguments an author already FIXED; a plugin reads out the ones nobody has fixed yet. One painter renders both, so the two readouts cannot drift.

  **A view is closed by the operator, never by an arrival (#425).** Found live while proving this: opening a /bin entry fetches its graph into a mount, and a listing arriving a moment later replaced the whole view — the fetch then resolved onto a mount no longer in the page, and the stage stayed empty. A listing now lands under whatever is being read, and CLOSE or Esc shows it. The smoke scenario that slept three seconds to dodge that race no longer needs to.

- a8449bc: feat: the roster shares, and a feed can be removed

  `setfacl` grants to an identity and applies to a feed, so the feed roster is where sharing belongs — a browser row offers SHARE only because the path it holds names a feed.

  The roster's rows learn the split the browser's already have: a click indicates, a double-click enters, and the action track is reserved on every row so a roster with verbs does not jump when one row starts speaking.

  - **SHARE** asks who, and the question itself says a grant cannot be taken back. The irreversibility is stated where the grant is made rather than discovered afterwards, and because the sentence lives in the kernel's ask, every surface says it.
  - Beside the verb, the row **reads back who already holds it** — a readout, not a verb: it says what the grant would be adding to.
  - **DELETE** lowers to `feed rm`, which is new: the kernel could delete a feed but no shell verb could. It asks first by default, naming the feed and what goes with it, and takes `-f` for a caller that has already asked its own question.

  `feed rm [<feed>] [-f]` joins the feed subcommands.

- 8446459: feat: a row is indicated before it is acted on

  The browser's rows have their verbs. Two problems had to be solved before they could:

  **There was no indicate gesture.** A click entered a directory, opened a file, opened a `/bin` entry — nothing meant "this one" without also meaning "go". A click now indicates and a double-click activates: the split the DAG scene already teaches, and what every file manager does. Only a listing that hides its verbs learns it — a browser given no verbs (a node's overlay) keeps its single click, since asking for a second click while offering nothing for the first is a worse bargain than the one it replaced.

  **A row that grew when indicated would make the listing jump.** The action track is reserved on every row at the capsule's own height, declared once and read by the track and the capsules alike, so what changes when a row speaks is what the track holds and never the geometry around it.

  Each verb lowers to a command the operator can read in the transcript:

  - **DELETE** → `rm -i` (`rm -ri` for a directory), so the kernel raises the confirmation and one confirmation grammar serves every surface.
  - **MOVE** / **COPY** → a one-operand `mv` / `cp`, whose missing destination is the ask that opens the errand.
  - **DOWNLOAD** → the file, as before.
  - **SHARE FEED n** → on any row whose path holds a feed, naming the feed because CUBE grants a feed and never a file, with the grants that already exist read out beside it.

  A `/bin` row is offered nothing: an executable the catalogue lists is not a file in a store.

  `setfacl <feed>` with no entry now **asks who to share it with**. A path and no entry names what to share and not with whom, which is a question rather than a usage error — the same law that made `mv foo` ask. Abandoning it shares nothing and says so.

- 17964a9: feat: SELECT is a mode, and a selection has verbs

  A mode describes how the field behaves, and this one changes what a click means. While SELECT is on a click gathers a row instead of indicating it, row verbs stand down — a row is not indicated then, it is selected — and the bar reads `SELECT · 2 SELECTED`, adding `· 1 SHOWN` when a filter hides some of what was gathered, since a verb acts on the selection and not on what is on screen.

  The selection belongs to the **field**: it survives a filter (which is how a selection gets built in a folder of hundreds) and the same rows arriving again; it is cleared by navigation, because a selection that follows the operator elsewhere is one they can act on without seeing; and leaving the mode clears nothing. Esc leaves SELECT before it retreats anywhere — but never while a question is open, since abandoning a question is an answer and one press must not answer two things.

  Its verbs ride the frame, and each is ONE command the operator could have typed:

  - `rm -rI "a" "b"` — **new `-I`**: one question for the whole list, naming how many, rather than one per file. A refusal removes nothing at all; there is no half of a set.
  - `mv -t` / `cp -t` — **new `-t <dir>`**: names a target directory so every operand is a source, and given no value it asks, wanting a directory.
  - `setfacl` over the **distinct feeds** the selection touches, which asks who once for the set.

  ## A defect this bought, and the guard for it

  The live run found the surface lowering a two-file selection to `mv a b` — which the shell correctly reads as "rename a onto b", and which moved one file of the pair onto the other. Chasing it turned up something worse and older: **a move onto a path the store already holds leaves a row CUBE's own API cannot serve, and one such row makes every listing of that folder fail** — the poisoning first seen in #462, now reproducible in three commands.

  `mv` refuses that move by name instead of attempting it, which costs one listing call and keeps the folder readable, and a failed move now reports the reason the kernel gave rather than a bare "Failed to move".

  Also: a browser re-lists after a verb that changed the folder it is showing (`fs.rm`, `fs.mv`, `fs.cp`) — `rm` reports what it removed, not where it removed it from, and a listing that keeps showing rows that are gone is a listing lying about the store.

### Patch Changes

- 3df1c41: docs(calypso): say calypso where the component is meant, and make it typeable

  Every other part of the stack is a noun with a role — cumin, salsa, chili, brasa, menu, chell, argus. The session supervisor was the odd one out, described by a flag on another program, so the prose said "the daemon" for something that already has a name, a package, a binary and a doctrine document.

  Host control is _calypso's_ policy; berths are calypso's; the wire is calypso's. "Grant calypso host access" says whose policy changed. "Grant the daemon" does not.

  Operator-facing text now names it: the flag help, the not-running message, the already-running refusal, the listening banner, the attach errors, the several-sessions chooser, and the host-control sentences — `upload` refusing without the `files` tier, the HOST banner, and argus's HOST lamp tooltip.

  The start hints used to read `chell --daemon <user>@<url>` while the prose said "run calypso". They now say `calypso <user>@<url>`, which is a real command, since calypso ships its own binary. The getting-started guide leads with what calypso _is_, then gives both ways to start it — standalone from a saved session, or through chell logging in fresh — because they genuinely differ and one does not replace the other.

  **Daemon survives where it is correct**: a mode name, an anchor, a make target, a background process. Code symbols are untouched — `daemon_launch` and its kin describe something that really is a daemon, and churning them buys nothing an operator sees. Command lines inside code blocks were left alone, so nothing became a command that does not exist.

- 04004cd: refactor(argus): one frame-and-field host for the tabular panes

  The files listing and the runs roster arrived at the same arrangement separately — mount a `RosterOrder` frame, append a scrolling field beneath it, fill the field with rows — so the arrangement was copy rather than shared code. A fix to one had to be written again for the other, and the stylesheet carried two field rules differing only by a `padding-right`.

  Both now use one host. The duplicated `field_open` is gone from each panel and the two rules collapse to a shared `.listing-field` plus a one-line files override.

  The host is deliberately narrower than planned. It was to own the state line and the empty state as well, but reading the panels closely those only resemble each other: the files bar toggles a single class and joins parts, while the runs bar swaps among three liveness classes and stays silent while a graph is on stage. Pulling them together would have changed behaviour, so they stay put, and the reasoning is recorded in the module rather than left to be re-litigated from resemblance.

  Nothing an operator sees changes. The argus smoke suite passes unedited at 63 checks, which is the evidence.

- 116e8ba: feat(listing): progress is a trait of a row, and a row can carry verbs

  The operator's observation: progress is not a PACS quirk. A feed row should say how far its work has got without anyone opening it, and every level should report — a series its own pull, a study the sum of its series, a patient the sum of its studies.

  **The wire could not say it.** The `feed.list` model carried id, title, owner, status, created and two totals that need resident topology, so a roster genuinely could not know a feed's progress. CUBE's own job counters were already on the process cache, so the kernel now derives `jobsDone` and `jobsTotal` from them — settled meaning finished, errored or cancelled — and they travel with the feed row rather than waiting for topology. Kernel, wire, surface, in that order.

  **Progress aggregates by addition, not by average.** A study's progress is the sum of its series'. An average would let one finished series of a hundred files outweigh a stalled one of ten thousand.

  **A row with nothing scheduled still gets a track**, dimmed. The absence of a bar reads as "no such thing"; a dim track reads as "nothing has happened yet", which is the truth and the more useful statement.

  **Actions are not traits.** A trait says what a row is under some column; an action is a verb applied to it, and it sits outside the column grid because it answers to no cap. Capsules stop click propagation, so pressing one is not also activating the row.

  **Expansion has two modes**, declared rather than assumed: `replace` leaves the parent behind, `fold` keeps it on stage with the child inside. PACS exercises both in the next slice.

  The runs roster gains NODES and PROGRESS, which widened its positional track list from seven columns to nine.

  One smoke assertion changed, and deliberately: it counted seven cells per row as a literal. It now counts cells against the number of caps, which is the invariant that actually protects a positional grid and needs no edit when a column is added.

- c721edc: refactor(argus): a listing column is declared once

  Both tabular panes said what their columns were twice: once to `RosterOrder`, which draws the caps and sorts by them, and again in the code that emitted each cell. The two could not drift visibly, because the grid would break, but they could drift in meaning — a cap saying one thing while the cell beneath it showed another.

  A trait now carries the cap's label, the cell's class, what the cell holds and how rows compare under it. `RosterOrder` takes its caps and its comparator from the same declaration that emits the cells, so the two cannot disagree.

  Comparison defaults to the cell's own text, so a column declares an ordering only where display and order genuinely differ: a size shown as `1.2 MB` sorting by bytes, a date shown short sorting by its full stamp.

  Row state stays out of the model. `files-denied`, `feedlist-arrived` and the status classes mark a row, not a column, and forcing them through a column model would say something false about them. A pane supplies them through its own hooks, and the module records why so the next reader does not unify them on resemblance.

  Nothing an operator sees changes. The argus smoke suite passes unedited at 63 checks, including the scenario that sorts and filters by these very columns.

- e5483dd: fix(argus): state wears the theme's colours, not literals

  The operator noticed the PACS progress bar was "all green-ish, looks out of place". It was: a hardcoded `linear-gradient(90deg, #2a5, #3c6)` on a surface where every other colour is a theme token. Looking properly, there were ten such literals — feed status, PACS badges, the subway diagram's failed stop, the offline lamp, the audio pill, the attach error — each ignoring whichever LCARS scheme is active.

  Worse, `--mars` was **referenced five times and defined nowhere**. Every rule using it had been silently inert: the refused-row colouring added yesterday, its strike-through tint, and the WARM-UP FAILED readout were all falling back to inherited colour rather than showing red. An undefined custom property fails quietly, which is why it looked plausible.

  State hues are now declared once and derived from the theme's seven base colours, so they follow the scheme: done from daybreak, running from orange, idle a dimmed pumpkin-pie for a track where nothing has happened yet. Error is the deliberate exception, mixed toward the palette rather than taken from it, because danger must not blend into a warm scheme.

  Chrome that is red _by design_ rather than by state — the LCARS close pill — gets a real `--mars` token of its own, so the two meanings stop borrowing each other's colour.

  No literal state colours remain. Smoke passes unedited at 63 checks.

- Updated dependencies [a7f057c]
- Updated dependencies [78d85ae]
- Updated dependencies [3df1c41]
- Updated dependencies [116e8ba]
- Updated dependencies [7181f7e]
- Updated dependencies [d2a4315]
- Updated dependencies [a245b5f]
- Updated dependencies [9e2a9dd]
- Updated dependencies [5a339f0]
- Updated dependencies [62761a3]
  - @fnndsc/calypso@0.10.0
  - @fnndsc/menu@0.4.0

argus is not published to npm, so changesets writes no changelog for it. This file is that record, kept by hand.

## 2026-09-04

fix(argus): the operator divides the stage, not a constant

The console could not be dragged past roughly half the frame. The drag had no cap of its own; the wall was a `min-height: 20rem` workspace floor on `main`. A floor there is a ceiling here, because the drawer can only grow into space the workspace will give up, and the floor was lifted only for the console's own zoom.

The floor is gone. The drag is now bounded only by what the screen imposes: a minimum so the strip stays grabbable, and a ceiling that keeps the console's own header on screen so the controls that shrink it again remain reachable.

fix(argus): the PACS listing uses the space it has, and the header slide stops guessing

**The progress bars sat where there was no room.** A series row put the description on `1fr` and the bar in a fixed cell wedged between the file count and the capsule, so the description hoarded a thousand-odd pixels of empty width while the bar had a few dozen. The description now takes what it needs up to a limit and the bar takes the rest, stretching from the description across to the modality.

**Enter runs the query** from any term field, not only the command line. Filling a field and pressing return is what a form means.

**Waiting is visible.** A query in flight shows a pacing bar and says so, rather than one line of static text that reads like a finished empty result. A pull in flight now draws a bar that fills by current over total, and paces when there is no total instead of pretending to a fraction it does not know; previously it only changed a word.

**A study wears the same frame as any other listing**, in the roster's own idiom: a bar of caps naming SERIES, STATE, MODALITY and FILES, sharing the row's track definition so each cap sits over its column.

**The header's slide distance is no longer a stale measurement.** It was captured once at the moment of the gesture, but the header's height is not fixed — version rows arrive from the daemon after attach — so the slide could fall short by anywhere from one to thirteen pixels depending on timing. It now tracks the header's resting extent and freezes during the slide, since zooming hides the lid and makes the header shorter than the distance it has to travel.

fix(argus): runs-02 gets the same frame treatment, and 02-CALYPSO matches ARGUS WEB

The runs roster shared one scrolling box with its caps, so its scrollbar ran the full height of the pane and up behind the frame — the same defect the files browser had. The caps now sit above a scrolling field, and the roster shows as a flex column rather than a block.

The version face stops being its own design. It had picked up a private set of overrides — smaller label pills, shrunken fonts, tightened line heights, a bespoke grid — none of which the ARGUS WEB face uses. They are gone. It now uses the same three-column idiom, the same type and the same pill width, verified against a live daemon: both faces report three columns, a 15.4px label, a 19.8px value and a 209px pill. The cycler gives back the width to make room, from two fifths of the band to under a third.

One structural correction stays: the columns belong on the readout, not on the face. The rows live inside an `about-rows` wrapper, so columns set a level above it fragment the wrapper rather than its rows, which left every row in the first column and the rest of the band empty.

Values still elide rather than wrap, so a long git hash or build date cannot disturb the layout, with the whole text on hover.

test(argus): the smoke suite waits for motion to stop instead of guessing how long it takes

Several scenarios slept a fixed number of milliseconds after a gesture that animates, then measured. That samples a CSS transition at an arbitrary moment: sometimes mid-glide, sometimes before the click had even registered. The header-slide check drifted between one and thirteen pixels of residue and occasionally read the header's full resting position, and the split-zoom, restore-strip and mode-frame checks flickered alongside it.

Scenarios now wait for the value under test to stop changing. The checks are stricter as a result, not looser: the header-slide tolerance goes back to a single pixel, where it had been widened to two to accommodate the noise.

No production behaviour changes here. The one thing worth stating plainly is what this was not: the slide distance was correct throughout, and two attempts to "fix" it in the page were reverted once the suite could measure it honestly.
