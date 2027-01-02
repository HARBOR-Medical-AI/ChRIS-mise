# @fnndsc/chili

## 3.10.7

### Patch Changes

- Updated dependencies [c07dc35]
- Updated dependencies [48e99b5]
- Updated dependencies [94991ae]
- Updated dependencies [491e345]
- Updated dependencies [974946f]
  - @fnndsc/cumin@3.34.0
  - @fnndsc/menu@0.48.0
  - @fnndsc/salsa@4.8.0

## 3.10.6

### Patch Changes

- Updated dependencies [b670db3]
- Updated dependencies [6522490]
  - @fnndsc/menu@0.47.0
  - @fnndsc/cumin@3.33.2

## 3.10.5

### Patch Changes

- Updated dependencies [62c4be4]
- Updated dependencies [d07f5bf]
- Updated dependencies [96952eb]
- Updated dependencies [c1f1134]
- Updated dependencies [f541ca6]
- Updated dependencies [e44519d]
- Updated dependencies [2536b03]
- Updated dependencies [7270c14]
  - @fnndsc/menu@0.46.0
  - @fnndsc/cumin@3.33.1

## 3.10.4

### Patch Changes

- Updated dependencies [9da46ca]
- Updated dependencies [685b053]
- Updated dependencies [8c40745]
- Updated dependencies [78f1ba5]
- Updated dependencies [baf959b]
- Updated dependencies [19ed33f]
- Updated dependencies [311ba50]
- Updated dependencies [1961e73]
- Updated dependencies [71a8863]
- Updated dependencies [311ba50]
- Updated dependencies [ad19ee4]
- Updated dependencies [311ba50]
- Updated dependencies [56ab9f8]
- Updated dependencies [8155671]
- Updated dependencies [1cbf984]
- Updated dependencies [5349c0e]
- Updated dependencies [c8c08c2]
- Updated dependencies [ee1c89a]
- Updated dependencies [a7c62e3]
  - @fnndsc/menu@0.45.0
  - @fnndsc/cumin@3.33.0
  - @fnndsc/salsa@4.7.0

## 3.10.3

### Patch Changes

- Updated dependencies [1c4b6a5]
  - @fnndsc/menu@0.44.0
  - @fnndsc/cumin@3.32.2

## 3.10.2

### Patch Changes

- Updated dependencies [65a708f]
- Updated dependencies [a962fb5]
  - @fnndsc/menu@0.43.0
  - @fnndsc/cumin@3.32.1

## 3.10.1

### Patch Changes

- 0fb688c: Close Round 4 S1 findings, redirect/pipe status propagation, and daemon/porter liveness guards.

  How: ARGUS honours `?ws=` only when `__ARGUS_DEV__` is active, keeps dormant group snapshots in `sessionStorage` without canvas thumbnails, and clears `sessionStorage` and `argus.*` `localStorage` keys on `LOG OUT`. `stratus` cluster teardown sweeps unattributed `openshift-tags.*` block volumes only when the compartment is the cluster's own (`clusters/<name>`). `chili` resolves only the parent path (`entry: true`) in `files_rm` and `files_mv` so links are removed or moved as links rather than their targets, refuses `<group> delete <searchable>` when `<searchable>` parses to zero `key:value` filters, and applies `.exitOverride()` to nested Commander programs. `brasa` propagates command failure status through `>` / `>>` redirects and `|` pipelines, refuses unresolved references before truncating a redirect target, and checks `surface_get()` in `capability_require`. `cumin`'s `pacsRetrieve_delete` falls back to `apiRoot_read(client)` when `auth.cubeUrl` is absent. `calypso` attaches error listeners to client WebSockets and host pipe `stdin` streams, and `porter` catches detached recovery/settle promises and bounds `docker exec` by a 10 s timeout and 1 MiB output limit.

- Updated dependencies [0fb688c]
  - @fnndsc/cumin@3.31.1

## 3.10.0

### Minor Changes

- ed2170f: A download writes only inside its destination, owner-only; a ChRIS name that would land elsewhere is refused. fond holds the places (`operatorFolder_place`, `operatorFile_place`, `placed_child`, a frozen `PlacedPath` token only fond can make, chained to the operator's root, held by identity and real path) and the one writer (`placedFile_write`: an owner-only temporary file made beside the place without following links, proved inside the root, renamed over the name; `placedFolder_make`). salsa now owns the local download (`download_one`, `download_many`, `deliveryRows_list`) and holds each listing row to the folder it was listed in (`files_listRecursiveChecked`); chili's download functions are thin wrappers over it, and brasa's `download` and berth's anchor call it without chili. Files are written 0600 (a berth anchor's 0400); a writable file in a read-only folder can no longer be replaced. On macOS a folder with an inheritable ACL allow entry refuses the download. `wireName_place` takes an ordinary colon as part of a name on POSIX and checks Windows names (devices, streams, trailing dots) on Windows. A new lint, `lint:host-writes`, lists every host write by call site.
- 59ddcbd: rm, rmdir and mv act only on what a whole listing proved holds the path, by its id, and say when CUBE did not finish.

  What holds a path is proved on every row of the parent's three listings: a row not directly inside the parent, one with no name, or one with no usable id fails the proof, a link CUBE lists twice is one link (twice at two addresses fails the proof), and a walk the server's own count calls short is never read as empty. The proof answers held, ambiguous or absent, or an error (ENOTDIR when a file is on the way). A folder, a file and a link are then removed and moved by id, at CUBE's own address for that id, built from the client's API root (`filebrowser/<id>/`, `userfiles/<id>/`, `filebrowser/linkfiles/<id>/`): no address a listing or a search row gave is asked, a row naming another origin, route or id is refused with no request made (the refusal names the row's origin and the route, id and origin expected, never a user, password, query or fragment), no request follows a redirect, and every request waits at most 30 s, chrisapi's own default. An older CUBE's rename field is still tried second for a file, only when CUBE says it did not read the first. Nothing lists the parent again or looks an id up in the last page of a collection, so `rm -r` works in a folder of more than a hundred. An answer at an item's own address counts only when it is exactly one item, its id a number equal to the one asked and its path usable; anything else is an error, and no move is asked on it. The proof, the act and every question after it go to one client, the session's when the proof began, and a proof an act is made on finds each parent fresh on that client (CUBE's search for the folder at the path, then its three collections read whole by that folder's id), never through the session's memo of folder lookups, which may name a folder since replaced at the path; a proof made only for showing may still use the memo; it is asked to be still the session's after each lookup and immediately before each request that changes anything, so a connection that changed refuses the act, an older CUBE's second rename request included. A removal is done only when the thing removed answers gone, asked of it alone once per interval until the deadline, which holds during a question too (none is begun after it, an answer that came after it is not taken, and one still out is aborted): a folder, a file or a link is gone only on CUBE's 404 at its own address (200 is there; a denial, any other status or no answer is unknown), and a search is never the evidence, since CUBE filters what it finds by who may see it. Otherwise it ends as "accepted, not confirmed" (errno `EINPROGRESS`): brasa's `rm` exits non-zero, not counted as removed and marked `unconfirmed` in rm's model, cached listings forgotten all the same, and exactly one DELETE asked. A DELETE that got no reply (a timeout, a lost answer) was asked and is not known: it is followed the same way, to removed or `EINPROGRESS`, never reported as a refusal; only a definite non-2xx answer refuses. A move that got no reply asks where the item is, and is done only when it is seen at the new path. chili's `rm` still exits 0 on an accepted-not-confirmed removal, though it reports it. `rmdir` asks the folder, by id, whether it is still the one at the path before and after its emptiness is read, and reads that emptiness of the folder's own three collections, by its id, never of what a path names now. `folderByPath_delete` follows the same rule. fond's dispatcher gains `holder_prove`, resolved as the operation it allows is resolved and an error (never an absence) for a path under a folder of mounts, one nothing serves, or one that resolves to a path another mount owns (`EXDEV`, as `rm`, `rm -r` and `rmdir` answer it too, so `rm -f` of such an alias is no success), and brasa's `rm`, `rmdir` and `mv` decide on it; a mount with its own verbs and no proof, such as `/proc/tags`, is asked directly as before. A rename with an operand under a folder of mounts is refused (`EXDEV`), and each operand is owned by its canonical name as proof and removal own theirs, so `/work/../mnt/team/report` is the team mount's (`EXDEV` from anywhere else). A move proves its source, destination and the place the entry takes once, chooses the final name in salsa's `path_move` alone, refuses a destination that is the source or lies inside it (`EINVAL`, on the memory mount too, which also refuses a held destination with `EEXIST` now), moves a folder only from the path it was proved at, and moves the proved holder by id; a link is not moved ("remove it and make it again"). chili's `mv` and `rm` hand their paths to salsa and decide nothing themselves, and chili's published `commands/fs/edit` module is removed. brasa's `edit` and `config write` save through salsa's proved replace (`file_write`), once, for a new document and an existing one alike, so the original survives every failure. The write binds the session's client at its start and makes its proof, upload, moves, lookups and cleanup on that one client, asking before each change that it is still the session's, the upload's post included: the upload goes to CUBE's own address for user files, built from the client's API root (`userfiles/`), never one the root's answer advertised, and follows no redirect (one is refused, naming only the origin expected); a connection that changed stops the write, undoes nothing, and names where each copy is, and `edit` keeps the edit in its private copy ("Your edits are preserved at …"). A failed write says its error as the reason, never a warning left after it, and every warning is shown, on success too, so a hidden `.name.mise-old-…` copy left behind is named. cumin gains `HolderClient` (`chrisIO.holderClient_bind`) with the acts by id (a delete answers `DeleteAnswer`: `accepted`, `unanswered` or, for a folder, `absent`), `folder_isEmptyById`, `holder_isGone`, `folder_openFresh` and an upload on the bound client, and `resources_getWhole` keeps each row's address when asked. salsa's `pathHolders_answer` and `pathHolders_prove` take the bound client for a proof an act is made on, and `folderEmptiness_prove` now takes `(acts, folder)`: the bound client and the proved folder, asked by its id.

- e887420: Two modules nothing used are gone from the deprecated chili package, and nothing new may start to depend on it.

  How: `@fnndsc/chili` is being retired (its logic to salsa, its verbs to brasa's builtins, its rendering to the surfaces). Removed, because nothing in the repository calls them: `lfs/lfs` and `commands/pipeline/run` (both reachable only as subpaths through the package's `./*` export: `@fnndsc/chili/lfs/lfs.js`, `@fnndsc/chili/commands/pipeline/run.js`), and the unused `chris_pull` inside the path command. The `chili` command and every other subpath stay. brasa no longer initialises the ChRIS connection a second time through chili: there is one connection, initialised once. chell no longer lists chili as a dependency it does not import, and its help no longer says unknown words go "to the chili CLI". Two checks keep it so: `lint:chili` counts brasa's imports of chili against a baseline that may only fall (36 files, 85 imports) and fails an import from any other workspace; `lint:pack` checks that every published package's `main`, `types`, `bin` and `exports` lead to files it would publish.

- 4ea7c28: Internal: exports no package in the stack calls are removed; nothing anyone runs changes.

  - calypso: `nonce_isValid` (the daemon's own instance check, `INSTANCE_QUERY` in `instance.ts`, stays), `consoleCage_isActive`, `token_writeFile`.
  - chili: `colorConfig_get`, `files_downloadManyWithProgress`, `rate_format`, `chiliWriter_set`, `chiliWrite` and the writer's `write` member, `json_render`, and the plugin input-format detection (`PluginInputFormat`, `DetectedFormat`, `input_detectFormat`, `pluginNameAndVersion_extractFromImage`, `pluginName_extractFromImage`).
  - cumin: `ChRISPACSRetrieveGroup`, `identityScope_passed`, `feedShares_list`, `chrisVersion_get`, the package's own `main()`, `queryIndex_note`, `pipeline_forget`, `pipelineMemo_count`.
  - fond: `FinalPathCheck`. menu: `ListingItemKind` and `LISTING_ITEM_KINDS`. stratus: `STRATUS_SEGMENT_KEYS`.
  - salsa: `computeResources_list`, `computeResources_listAll`, `job_feedID_get`, `identifyingField_find`, `STOOD_IN_FIELDS`, `criteria_standIn`, `pipelines_listAll`, `dictionary_formatAsCLI`, `plugin_searchPeersByImage`, `storeImport_isSupported`, `feedStatus_refresh`, `files_copy`, `files_copyRecursively` (`path_copy` and the PACS copy's `files_copyTree` remain), and `procTopology_reconcileFeeds` with the scoped reconciliation only it started.
  - brasa: `builtinCommand_descriptionGet`, `pacs_tagValueExtract` (cumin's `tag_extractValue` is the one unwrapper), `path_resolvePure` and `PathContext`, `stackBanner_build` and `stackBanner_compose` (`stackBanner_rows` remains), `shellArguments_pathnameExpanded`.
  - chell: the unused `bootsequence_printIntroPanels`.

### Patch Changes

- 02ad86f: A line ends with the status of the last command it ran, so `cd /nope || pwd` exits 0 and a script line like it goes on. The session's exit status is the one word on whether a line failed: each command of a list starts from a cleared status, a command that answered an error with no status set ends 1, a host command (`!…`) ends with its own code (128 plus the signal's number when a signal ended it, 143 for SIGTERM, here and on the daemon's host), a line or a command of a list that throws ends with the failing status it set or 1, and a list ends with the last command it ran. Everything that judged a line by "any error answered" now reads that status: `chell -c` and `chell -f` (each exits with the code its own line ended with, heard as the line ends, so a joblet settling afterwards never changes it), `play` and scripts, a capture (`X=$(…)`, judged from a cleared status; one that failed leaves the name as it was and ends with the command's own status, so `X=$(!exit 7)` ends 7), a joblet, the daemon's `result` status, a remote `chell -c` and argus's screens, the TD controller's included; an answer's errors are read only from a daemon that sends no status. A line that is stopped (STOP, Ctrl-C) runs nothing after the command it stopped, `a || b` and `a; b` alike, and a list it cut short ends with its failure, or 130; `play` starts no manifest line once a STOP is taken (one taken while the manifest is read runs or previews none, and fails a manifest with no lines, saying no command ran; one taken while the play gives the session its place back fails it too), and fails, though a question in the line was answered no first; a plain no still ends the play as a choice. A host command stopped on the daemon's host ends 130 though it then exited 0, and one stopped before it started never starts. With `-e`, a command that fails ends the list (not only one that throws) unless a `||` or `&&` after it guards it, as `sh -e` does.

  A password login that fails no longer ends the process: cumin's `connection_connect` rejects with what failed, in words (CUBE refusing the credentials, an untrusted certificate, an unreachable host), and the caller says it. A wrong password given to `connect` inside a session no longer ends the session or the daemon hosting it; `chili connect` run on its own still exits 1. The `debug` option of `connection_connect`, which only chose between throwing and exiting, is gone.

  `sudo` says a failure as what failed: a question that could not be asked as itself, a sign-in that failed as `could not sign in as <user>` with the reason (a refusal, a certificate, an unreachable CUBE), and a command that failed as the administrator as `sudo <command>: …`, never all of them as "authentication failed".

  A search CUBE refuses is refused. cumin's `resources_getList` used to ask again without the search and redo it on that one page by substring, so chili's `--search` and `files delete <field>:<value>` could answer, or delete, every substring match on one page; they now say CUBE's refusal. Nothing of the query before stays readable while CUBE is asked, so a refusal never shows the last query's rows, and a query that came back with nothing (a bounded or searched page that did not arrive) answers no rows: its rows are never read by asking again without the search. Only a resource whose last read named no search or bound loads its whole collection when its rows are read, so such a read that failed is simply read again; of reads that overlap, only the newest one's answer is kept, and an older one gives its own caller nothing (a walk it was part of fails rather than read the newer one's rows). cumin's `options_simplify` is gone.

  Removed, since nothing called them and neither could do what it said: salsa's `plugin_assignToComputeResources` (it wrote no assignment and answered true), and fond's `errorStack_configure` with cumin's re-export of it (the stack is made once, as imported, so it changed nothing).

- 767a66d: mkdir, touch, cp and a PACS CSV export write only where a whole listing proved the name free; a copy never writes over.

  Every check of "is this name free" decides on salsa's whole proof of the path, made fresh on the one client the act is bound to: the native mount's `mkdir`, `mkdir -p` (every folder on the way proved, up to the root), `write`, `cp` and `rename`, and salsa's `files_mkdir`, `files_create` and `files_touch`. A listing refused or cut short on a later page is never read as a free name, so nothing is made over a file the unread page held. A plain `touch` leaves a file already there as it is (the mount is handed a write that keeps what is there, fond's `WriteOptions`) and is an error over a folder or two holders; `touch` with content replaces through the proved swap. A copy is create-only: `cp -r` reads its source whole first (every folder's folders, files and links in full, each file then read by the id that walk gave it; a refused page fails the copy before anything is written), proves each destination folder whole once, and refuses and says each child already held there, with no upload, move or delete for it; a link in the source is said and not copied. `cp` of one file onto a held name is `EEXIST`. `net query … --csv` proves the folder it writes into (made only when proved missing), writes create-only unless `--force`, and with `--force` replaces through the proved swap, the original kept until the new table is at its name. salsa's `files_delete` deletes by id at CUBE's own address and waits to see it gone. `edit` binds the client its save goes to before it finds and reads the file, and `config write` before it resolves its path: a connection that changed refuses the save, and `edit` keeps the edit ("Your edits are preserved at …"). A gateway's 502, 503 or 504 to a delete or a move is no reply, never a refusal: a delete is followed until seen gone, a move asks where the item is, and nothing is asked again. The native mount's `holder_prove` proves fresh on the session's client, as the act it decides will. A test in salsa's suite walks the call closure of every mutation, through the type checker, and fails on any listing but the proofs and the strict listing. salsa no longer exports `pathHolders_find`, `folderPath_holder` or `FolderPathHolder`, and `files_create` and `files_mkdir` take no option to skip their proof.

  `upload` (and a berth's close) stores each file through salsa's proved create on one bound client: every folder it lands in is proved whole once, a free name is written create-only, a held name refuses that file and says so ("Not uploaded: a file already holds …"), with no twin beside it and no CUBE rename reported as done; inside a folder the operator agreed to merge into ("Merge/overwrite?", or a forced upload) a file one file holds is replaced through the proved swap, as the question said. `cp -r` proves its source one folder now, on the copy's client, and walks it and every folder below it by id there, never through the session's memo of lookups (a folder replaced at the path since is the one copied), and every file's bytes, `cp` of one file included, are read on that client. `mkdir -p` proves every folder on the way: a folder and a file sharing a name above the target refuse it (`EPERM`), a file there is `ENOTDIR`, and an `EEXIST` carries what the proof found (fond's `vfs_failHeld`, `held` on the outcome), so `mkdir -p` over twins, or over something CUBE said arrived, is "File exists", never an existing directory. A folder is made on the bound client only after it is asked again, after the folder list is read and immediately before the post; it counts as made only when CUBE's answer names exactly that one folder, and a 5xx or a post sent with no reply is settled by a fresh look at the path: a folder found then is there with its maker unknown (cumin's `FolderPosted` `present`, never `made`), which `mkdir` reports as there and says it cannot tell who made it ("Directory there: …", never "Created directory", its model `present`, not `created`, and no failure; fond's `vfs_okPresent` sets `present` on the outcome), and which `cp -r` takes as held, skipping what the source holds below it and saying so; an error the SDK raised before sending is an error, with no look. An `edit` whose read could not bind refuses the save and keeps the edit (salsa's `fileWrite_bind` answers null, never "bind now"); a feed's note or title saved through `edit` goes on the client it was read under, asked after its lookups and immediately before the change (fond's `WriteOptions.identity`), and a projection that keeps its files itself is unaffected. `net query … --csv` says every warning its write left (a table kept at a recovery name) and forgets the listings a write that failed part way may have changed. A move answered 502, 503 or 504 says "CUBE answered 503", not "CUBE gave no reply"; it is followed as before. A proved swap whose proof of the name throws once the original is set aside proves nothing, and the error names where the original and the new content are; a removal of the set-aside original that throws once the new content is at its name leaves the write done, with a warning naming the original's path.

  `chefs upload` and `path upload` store each file through the same proved plan, create-only, keeping where each puts a file: a held name refuses that file, and nothing is posted onto it (salsa's `files_uploadPath` and `uploadPlanCreateOnly_make`; cumin's `uploadLocalPath` walks the local tree and hands each file to the caller's store). `upload --force` of one file onto a name one file holds replaces it through the proved swap, as a merge does; a folder, twins or a link there still refuse. An upload tries a file again only when nothing that could change CUBE was asked: a failure after an upload whose POST left, a move or a delete (a replacement at its name but not seen there, or a look that threw) is final (cumin's `TransferFinalError`), whether it was returned or thrown, so no second staging file is posted, and the error names where the original and the new content are; an upload that failed before its POST left (no connection made, the connection changed) changed nothing and is tried again (cumin's `HolderClient.file_uploadReceipted` tells its caller when the POST left). A cancel that comes while such a final failure is in flight reports it, with its words, and cancels only what had not started. `UploadPlan.file_store` reads a path written without its leading slash from the root, as `file_tryStore` does. An upload's destination folder and target are read as every proof reads them: a row listed twice is one holder, so a file listed twice is replaced in a merge as one file, and two folders at a target refuse the upload, with no merge asked. `chefs upload` of a local folder names each nested folder once (`study/series/scan.txt` to `/dest` lands at `/dest/study/series/scan.txt`; cumin's `localPath_upload`), reads the local path as written, as the shell would, and lands a folder under the last name of its path resolved (salsa's `files_uploadPath`: `study/old/..`, or `..` itself, lands under its own name, never above the destination; a folder written with `.` last, `.` itself included, puts its contents in the destination, as before), and places nothing but below the destination: in cumin's walk a folder with no name of its own (the root, or `..` not resolved), or a local entry named `..` or holding a slash, is refused and said. A merge agreed into a folder is scoped to that folder read from the root, as each file is (`/dest/./study` is `/dest/study`). cumin's boolean `chrisIO.folder_create` answers true only for a folder made: a folder there after a post CUBE did not answer is an error that says who made it is not known. `mkdir -p` proves every folder on the way up to the root, the parent already there included, each exactly one folder, and a folder already there is taken as one (salsa's `files_mkdir`, a placed write's parent, `mkdir`'s parent, `mkdir -p` of the folder itself) only on that same proof of the way above it: `mkdir -p` of a folder under a folder and a file sharing a name is `EPERM`, never an existing directory. `cp -r` settles each source folder's names before it writes anything: a holder listed twice is one, and a name two holders share (two files, a folder and a file) is refused and said, with nothing written for it or below it (salsa's `sourceTree_walk` answers a `SourceTree`).

- 616b812: A session no longer starts docker, or reads a key file or a checkout, on its host unless its operator granted that tier.

  How: a new surface capability, `engineProcesses`, is true for a person's own local shell and, for a daemon, only with the `shell` tier of host control; an attached surface cannot raise it. `plugin add` of an image gives salsa a docker runner only then, and salsa starts none on its own (`plugin_add`'s runner is optional; chili's own command line trusts docker for its process with `hostDocker_trust`). `--ssh-key-file` and `cluster adopt --from` are refused without the `files` tier before the path is touched. `scripts add` and `scripts pull` (git), `vm shell` (ssh-keygen and its session) and chili's `path scan --mermaid`/`--save` and `man doc --browser` need the `shell` tier too; a session without it still lists, opens and plays scripts already there. chili's command is now `dist/bin.js`: importing chili runs nothing. The refusals (`hostDisk_refusal`, `hostProcess_refusal`, `hostTasks_refusal`) now live in `@fnndsc/brasa`'s `core/hostGate`; `lint:hostgate` lists every engine source that imports `fs` or `child_process` with its reason.

- 139ec23: An answer from CUBE is checked before it is used: a missing or mistyped field fails by name, not later. A field a caller reads without looking must be there and be the kind that is read. Until now the adapter handed an answer back as whatever type its caller named, and a missing id or a string where a number is read went on to fail somewhere else, or not at all. A failure says which field of what was wrong (`CUBE answered a feed whose id is missing, where a number is read`) and never prints the value. A list fails whole on its first bad row and names the row: no listing is returned short by rows it does not mention. Data that is absent is still an empty list; data that is there and is not a list is now an error and no longer an empty list.

  **Incompatible for callers of three exported functions.** `listData_get`, `itemData_get` and `items_get` each take a second argument, the shape, and take no type argument: `listData_get<Feed>(list)` becomes `listData_get(list, shape_build<Feed>('a feed')(['id', 'number'], ['name', 'string']))`, and `shape_object<T>('a thing')` asks only that each row be an object. `shape_build`, `shape_object`, `shape_nullable`, `ShapeError` and the `Shape` type are exported with them. The old one-argument form does not compile.

  In menu, `progressKindSchema` and `progressUnitSchema` are typed as what they yield: the enum or `undefined`. They already parsed an unknown value to `undefined`, while their type claimed the enum.

  Fields that CUBE may answer as null are typed so: the optional text and number fields of `PluginInstanceData`, `PluginData`, `ComputeResourceData`, `InstanceParameterData`, `PipelineRecord` and `PACSQueryRecord` are `string | null` or `number | null` where they were `string` or `number`, and each is held to its kind when it is there. A caller that passed one on as `string | undefined` now has to say what null becomes. `plugin info` no longer shows a null title, description, authors, documentation or category. `shape_build` takes only an object's type. A page whose `data` is there and is not a list, a served item with no data, and a list with a hole in it are each refused where they were read as empty or passed over.

  A plugin instance, listed or read by itself, is held to its id, its feed's id, its plugin's name and its parent's id; a row without them was handed on as a job with no number. A pipeline is held to what one is before it is kept for a later read. Creating a PACS query fails when CUBE gives no receipt with a numeric id, where it answered a query with no id. A feed note with only a title is read as before. `shape_build` and `shape_object` do not take a list's or a function's type.

- cbe6af3: Decompose high-complexity functions into focused RPN-named helpers and clear all shape ratchet ceilings to zero.
- 346dc21: One grammar reads terminal escapes everywhere: a code cut across two writes or an OSC link no longer leaks into words.

  `@fnndsc/menu` holds the escape grammar, one ECMA-48 state machine: CSI and its one-byte C1 form, OSC to BEL or either ST, DCS, SOS, PM and APC to either ST, charset and two-byte escapes, CAN and SUB aborting, a long string control discarded with bounded memory, its kept payload counted in the UTF-8 bytes of whole characters. An SGR's `:` subparameters keep their structure, so `38:2::255:0:0` draws red and `4:0` ends an underline (`4:2`–`4:5` draw double, curly, dotted and dashed ones); a character cut between a surrogate pair's halves, or with a sequence between them, is handed over whole; chell's row counter counts what the terminal is actually handed; a byte stream keeps a leading U+FEFF as the string face does. It reads a whole text (`ansi_strip`, `ansi_width`, `ansi_present`, `ansi_tokenize`, and `ansi_renderHtml` rebuilt on it) or a stream (`AnsiTokenizer` for typed tokens, `AnsiPlainStream` for words, from strings or UTF-8 bytes), and a text reads the same however it was cut; `textChunkings_list` and `byteChunkings_list` give a stream reader's tests the cuts. It also states the terminal state mark (`TERMINAL_STATE_OSC`, `TerminalState`, `terminalState_render`, `terminalState_parse`, `terminalState_isRunning`) that chell writes and ARGUS reads. The engine's pipe and tee boundary, a joblet's log (each channel its own stream), `ls`, `lolcat`, the notes, stratus's plugin rows, the daemon face's and console cage's log (each stream read on its own onto the one screen line, the line not yet ended replayed at the final handover), chell's row counter (a cursor save and restore read where they stand, wraps as an autowrapping terminal makes them) and widths, porter's boot rows and a stopped berth's last words (read from the engine's frames in order, each stream decoded whole), chili's widths, and ARGUS's readings, script and TD screens, trek bridge and console stream all use it. brasa no longer exports `ansi_strip`, and ARGUS's `answerModel` no longer exports `ansi_strip` (take menu's). A listing look (`ListingLook`, `@fnndsc/fond`) now measures its own coloured names (`name_width`), so fond reads no escape itself. A colour set on one line of the ARGUS console now goes on into the next, as on a terminal. `npm run lint:seam` refuses an escape pattern outside menu's grammar, and an inline comment cannot excuse one.

- bf4506b: Close Round 3 audit findings across script resolution, alias invalidation, grant writes, seed status, and CLI exits.

  - **`@fnndsc/chell`**: `script_execute` canonicalizes the verified local script path with `realpathSync.native` so symlinked parent components followed by `..` prove and play the exact physical script file opened on disk.
  - **`@fnndsc/cumin` & `@fnndsc/brasa`**: `ListCache` exposes `stamp_isStale` and `resolvedPath_get` publicly, persists and restores optional `resolvedPath` targets across listing checkpoints, and evicts or dirties matching alias entries when `cache_invalidate`, `cache_invalidateTree`, `cache_markDirty`, or feed-roster invalidation touches the underlying store folder or feed.
  - **`@fnndsc/porter`**: `GrantStore.file_write` writes `door-grants.json` through `recordFile_writeAsync` so `0o600` permissions hold under restrictive umasks (`0o777`), and `HitLimit.hit_wait` shares the full-table admission check (`full_wait`) with `hit_take`.
  - **`@fnndsc/stratus`**: `seedJob_wait` and `seedResult_summarize` validate Kubernetes job `succeeded`/`failed` counts as nonnegative `int32` integers and honor terminal `Failed=True` job conditions before issuing a provisioning receipt.
  - **`@fnndsc/chili`**: `run`, `FileGroupHandler.files_share`, and `FileController.files_share` record a nonzero `process.exitCode` via `chiliExitCode_note` only on standalone CLI invocations outside `chili_capture`, so embedded `run_capture` callers never have their `process.exitCode` overwritten.

- 90eab39: Sharing a file by its id now says that it cannot, instead of printing a line and reporting success with nothing shared.

  salsa's `files_share` never shared anything: it printed "Sharing file ..." and answered true. It now answers false, leaves the reason on the error stack, and prints nothing; chili's file controller reports that reason. Permissions are set with `setfacl`.

- 4fd3c22: A folder upload that is declined, cannot ask, or cannot check its destination now sends nothing.

  The question "merge into the folder already there?" was asked inside a block that treated any failure as "the listing failed, carry on", so a "no", and a prompt that could not be shown, were swallowed and the upload went ahead. The question is now asked before the first file is sent, for every folder among the sources and not only a lone one, and nothing catches the answer. A destination that cannot be checked stops the upload, and so does one where a file or a link holds the path the folder would take; only proved absence, or a yes, lets a folder through.

- 0e565a4: Whoever is connected now is who every request is made as, and whose answers are kept. A transfer made under `sudo` no longer leaves later transfers running as the administrator, and after `connect` as another user, or to another CUBE, nothing is sent with the first user's token or answered from what the first user was shown (`/bin`, listings, the job tree, tags, PACS facts, the query index). Logging out drops the client as well as the token.

  How: cumin's transfer, feed, plugin, resource and file-browser classes ask the connection for its client each time and keep none. A change of identity (a login, a context that names another user or CUBE, a logout) is numbered, in `@fnndsc/cumin/identity-epoch`: the caches empty themselves at each change, take a fill only from work begun under the identity now connected, and neither answer nor keep anything for work done as another user. A line of input is begun as one such piece of work through a new optional `Backend.work_run` in brasa, and the boot warm-up is another. Checkpoint watchers and the query index's flush at exit stop writing under an identity's name once another has connected.

  Also: two downloads at once each report their own reason when CUBE refuses them; a folder's record is kept under one spelling of its path (`home/a`, `/home/a` and `/home/a/` are one), and deleting a folder by path no longer waits out its timeout on a remembered copy; two commands captured from chili at once no longer take each other's output; and a pause in a VM build no longer leaves a listener behind on the build's signal each time it ends.

- Updated dependencies [8d93d31]
- Updated dependencies [80811d8]
- Updated dependencies [730da29]
- Updated dependencies [9ad35e1]
- Updated dependencies [ed2170f]
- Updated dependencies [1d13ae8]
- Updated dependencies [02ad86f]
- Updated dependencies [5939023]
- Updated dependencies [d2e88bb]
- Updated dependencies [767a66d]
- Updated dependencies [4f6862c]
- Updated dependencies [4f6862c]
- Updated dependencies [59ddcbd]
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
- Updated dependencies [26419a8]
- Updated dependencies [2691e29]
- Updated dependencies [2a6b412]
- Updated dependencies [23f3fdf]
- Updated dependencies [8c9b531]
- Updated dependencies [23f3fdf]
- Updated dependencies [fe49411]
- Updated dependencies [569270b]
- Updated dependencies [26419a8]
- Updated dependencies [2f75ae6]
- Updated dependencies [15271c3]
- Updated dependencies [346dc21]
- Updated dependencies [17ca76b]
- Updated dependencies [4cac85a]
- Updated dependencies [9b74e1e]
- Updated dependencies [51522c9]
- Updated dependencies [db918d9]
- Updated dependencies [bf4506b]
- Updated dependencies [2a6b412]
- Updated dependencies [23f3fdf]
- Updated dependencies [9232cf1]
- Updated dependencies [4f6862c]
- Updated dependencies [90eab39]
- Updated dependencies [8e5aff5]
- Updated dependencies [f8b18cc]
- Updated dependencies [1a09210]
- Updated dependencies [c72bd18]
- Updated dependencies [4ea7c28]
- Updated dependencies [12fd337]
- Updated dependencies [aa0f895]
- Updated dependencies [0e565a4]
- Updated dependencies [d6e49b7]
  - @fnndsc/fond@0.7.0
  - @fnndsc/salsa@4.6.0
  - @fnndsc/cumin@3.31.0
  - @fnndsc/menu@0.42.0

## 3.9.5

### Patch Changes

- 0598ad2: Folder downloads and uploads move their files through cumin's transfer pool, 8 at a time unless told otherwise.

  `files_downloadWithProgress`, `files_downloadManyWithProgress` and `files_uploadWithProgress` take `jobs` and `signal`; their summaries carry `failedPaths` (each file that failed after its retry) and `cancelledCount`. Progress still counts files as each one ends, in whatever order. An upload CUBE refuses fails with the reason the upload noted, rather than `Failed to upload`.

- Updated dependencies [0598ad2]
- Updated dependencies [0598ad2]
- Updated dependencies [0598ad2]
  - @fnndsc/cumin@3.30.6
  - @fnndsc/fond@0.6.2
  - @fnndsc/salsa@4.5.5

## 3.9.4

### Patch Changes

- d820228: Every file command reads and writes through a run's `/proc/jobs` data link and any `.chrislink`; Tab completes their options.

  `cat`, `grep`, `wc`, `head`, `tail`, `sort`, `uniq`, `cut`, `cp`, `mv`, `rm`, `rmdir`, `mkdir`, `touch`, `find`, `edit`, `config`, `upload` and `file` are each declared in one record: grammar, argument kinds, handler, holds and help. `find` declares an expression grammar of its own, with its own completion of tests, `-type` and `-status` words, and paths. Their lines parse with GNU `getopt_long` rules (`--highlight[=language]` takes its value only in its own word; `head -5` is `head -n 5`) and a bad one is refused in the parser's words with a usage generated from the grammar.

  Every file command, readers and writers, now finds where a path lives in CUBE through one resolver (`storePath_resolve`), and so does the dispatcher for any path handed to the store, `cd`, `tree`, `du`, `ls -d` and berth. A write through a link lands in the folder the link points at; `rm`, `rmdir` and `mv` act on a link itself, never on what it points at; `find` walks a starting point at its target and lists links below it as links. CUBE's link walk (`logicalPath_resolve`, the path mapper) moves from chili to salsa; brasa's own `/proc` regex in berth, the physical-mode link walk and `cd`'s parent-listing lookup are gone.

  What changes on a line:

  - the GNU flags people use run in the session on every surface: `sort -h -V` beside `-n -r -k -t -u -f`, `head -c N` and `tail -c N`, `tail -f` (a ChRIS file or a pipe is read once, and it says so), and grep's `-n -l -o -h -H -r -A -B -C` and `--color[=WHEN]` beside `-i -v -w -E -F -c -e`; a flag none of them takes is refused rather than handed to the system program (`command sort …` still reaches it), and so are `sort -k2n` and a second `uniq` operand;
  - `grep` reads named ChRIS files itself (`name:` before each line for more than one, the path as typed), rather than handing a file operand to the system grep; with `-e` every operand is a file and globs; for a numbered listing the line-and-file flags (`-n -l -o -h -H -r -A -B -C`) are refused, since a listing keeps whole rows; its footer spells the line from its options (`grep -i -v x`);
  - `cat --highlight --no-highlight` does not highlight, whichever comes last;
  - `cp`, `mv`, `rm`, `rmdir`, `mkdir`, `touch`, `cat`, `edit` and `upload` with too few operands are refused by the parser with exit status 1, rather than printing their usage; `edit` refuses a second operand rather than ignoring it;
  - `cp -t … -r` copies folders; `cp` and `mv` take `--target-directory <dir>`;
  - `config write <path> <base64>` writes again (it had been refused with its usage whatever it was given);
  - `upload` exits 1 when any file fails, and tells a wildcard in its source by its characters;
  - `find` and `upload` operands are no longer globbed by the shell before the command sees them (`find` never globs; `upload` matches its own host source);
  - `tree`, `du` and `find` given a `/proc/jobs` data path or a link draw, size and walk its target, shown under the path as typed: `tree <path>` hangs from that path rather than from the root, and `tree --path` and `du` name every entry under it.

- Updated dependencies [d820228]
  - @fnndsc/salsa@4.5.4

## 3.9.3

### Patch Changes

- Updated dependencies [6223aeb]
- Updated dependencies [fe455c9]
  - @fnndsc/menu@0.41.0
  - @fnndsc/cumin@3.30.3

## 3.9.2

### Patch Changes

- Updated dependencies [0f87832]
  - @fnndsc/menu@0.40.0
  - @fnndsc/cumin@3.30.2

## 3.9.1

### Patch Changes

- Updated dependencies [8f565de]
  - @fnndsc/menu@0.39.0
  - @fnndsc/cumin@3.30.1

## 3.9.0

### Minor Changes

- de5a6bf: A CUBE fills itself from the plugin index in git, with a plan and one question; descriptors are checked before upload.

  `plugin sync [source]` reads FNNDSC/chris-plugins (or another index: a GitHub repository at a ref, a directory or `.tar.gz` in CUBE, or a host path), compares it with the connected CUBE and shows the plan — add, add beside an older version, skip, and the reports (newer here, a different descriptor, an image under another version, here but not in the index, a descriptor that fails the checks) — then asks once and uploads four at a time; it never deletes or changes a plugin already there, `--plan` stops at the plan, `--ref` pins the index, and a non-administrator sees the plan and the `sudo` line. `plugin validate` checks descriptors without a CUBE: the index's schema, CUBE's upload rules, the file name, case clashes and every image on its registry (`--offline` skips the last and says so). `plugin index` shows or sets the index sync reads. `plugin add` takes `--json <file>`, and a plugin URL in another CUBE is passed to CUBE's upload; every refusal carries CUBE's own reason. `plugin add` now lives in salsa and brasa: chili's `plugins add` hands its words to salsa, and chili's docker helpers are gone.

### Patch Changes

- Updated dependencies [de5a6bf]
  - @fnndsc/salsa@4.5.0
  - @fnndsc/cumin@3.30.0
  - @fnndsc/menu@0.38.0

## 3.8.8

### Patch Changes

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
  - @fnndsc/cumin@3.29.10

## 3.8.7

### Patch Changes

- Updated dependencies [352794c]
  - @fnndsc/menu@0.36.0
  - @fnndsc/cumin@3.29.9

## 3.8.6

### Patch Changes

- Updated dependencies [2c02bd2]
- Updated dependencies [28a2e89]
- Updated dependencies [274ef4c]
  - @fnndsc/menu@0.35.0
  - @fnndsc/cumin@3.29.8

## 3.8.5

### Patch Changes

- e282d3a: Downloading two sources that share a name keeps both, each under its parent's name, and says so.

  `download a/data b/data <dir>` kept the first `data` and dropped the second without a word (#1364). Sources whose basenames collide now land as `<parent>/<name>` under the destination, and the notice channel names what was kept where.

- Updated dependencies [e282d3a]
  - @fnndsc/salsa@4.4.4

## 3.8.4

### Patch Changes

- Updated dependencies [fa14453]
  - @fnndsc/menu@0.34.0
  - @fnndsc/cumin@3.29.7

## 3.8.3

### Patch Changes

- Updated dependencies [ecc91e9]
  - @fnndsc/menu@0.33.0
  - @fnndsc/cumin@3.29.6

## 3.8.2

### Patch Changes

- Updated dependencies [f6790b6]
  - @fnndsc/menu@0.32.0
  - @fnndsc/cumin@3.29.5

## 3.8.1

### Patch Changes

- 56debd5: A read runs while another line works: `ls` in a browser comes back while a PACS pull runs in a console. Each command says what it changes of the session, and calypso runs lines side by side unless they change the same piece: a read holds nothing, `cd` holds the working directory, `gather` the cohort, and a command that has not said holds the whole session, so it waits and is waited for as before (#1273).

  Each line keeps its own slot in calypso (its surface, its questions, its STOP) and in the kernel (its cancellation, a played manifest's depth and recorder mute, and the directory it stands in, read once when it first asks), so the per-command hand-over a question used to need (`turn_leave`, `turn_resume`, `turn_abort`) is gone; a STOP names the line it reaches. `tree` and `du` scan a named folder where it stands (chili's `scan_do` takes a `folder`) instead of moving the shared directory there and back.

- Updated dependencies [41769da]
- Updated dependencies [0efbb7c]
- Updated dependencies [b8bc519]
  - @fnndsc/menu@0.31.0
  - @fnndsc/cumin@3.29.3

## 3.8.0

### Minor Changes

- 02c20bf: Every function name now says what it does: the 462 that put a preposition where the verb goes are renamed (#1227).

  The style guide names a function `<subject>[Qualifier]_<verb>[Adverb]`. Names such as `answerRows_of`, `seriesUID_ofPath`, `options_toParams` and `ask_onPane` put a preposition in the verb's place, which names the result without saying whether the function derives, parses, builds or renders it. They are now `answerRows_derive`, `seriesUID_parse`, `options_convertToParams` and `askOnPane_await`. A preposition may still qualify the verb (`x_readFromCache`) or the object (`askOnPane_await`); it may not start the method.

  `npm run lint:rpn` (`scripts/rpn-prepositions.mjs`) refuses a function, `const` function or underscored method whose method is, or starts with, `of`, `to`, `with`, `from`, `for`, `by`, `as`, `in`, `on` or `at`, and CI runs it. The exported names change with no aliases kept: nothing outside this repository imports them.

### Patch Changes

- Updated dependencies [fd1711f]
- Updated dependencies [4bc9d87]
- Updated dependencies [02c20bf]
- Updated dependencies [55e2041]
  - @fnndsc/menu@0.30.0
  - @fnndsc/cumin@3.29.0
  - @fnndsc/fond@0.6.0
  - @fnndsc/salsa@4.4.0

## 3.7.16

### Patch Changes

- Updated dependencies [e1d052d]
- Updated dependencies [a0fa450]
- Updated dependencies [05ec948]
- Updated dependencies [46bc80d]
  - @fnndsc/menu@0.29.0
  - @fnndsc/salsa@4.3.0
  - @fnndsc/cumin@3.28.6

## 3.7.15

### Patch Changes

- Updated dependencies [01fcb59]
- Updated dependencies [49ccdfd]
- Updated dependencies [49501d4]
- Updated dependencies [14f8fc1]
- Updated dependencies [dcdc6cd]
  - @fnndsc/fond@0.5.1
  - @fnndsc/menu@0.28.0
  - @fnndsc/cumin@3.28.4

## 3.7.14

### Patch Changes

- Updated dependencies [1e637f1]
  - @fnndsc/fond@0.5.0
  - @fnndsc/cumin@3.28.3
  - @fnndsc/salsa@4.2.1

## 3.7.13

### Patch Changes

- Updated dependencies [21649d1]
  - @fnndsc/menu@0.27.0
  - @fnndsc/cumin@3.28.2

## 3.7.12

### Patch Changes

- Updated dependencies [e9d9540]
  - @fnndsc/fond@0.4.0
  - @fnndsc/salsa@4.1.0
  - @fnndsc/cumin@3.27.20

## 3.7.11

### Patch Changes

- Updated dependencies [c7acb1b]
- Updated dependencies [fb6813d]
  - @fnndsc/salsa@4.0.6
  - @fnndsc/menu@0.26.0
  - @fnndsc/cumin@3.27.19

## 3.7.10

### Patch Changes

- Updated dependencies [66f1956]
  - @fnndsc/menu@0.25.0
  - @fnndsc/cumin@3.27.17

## 3.7.9

### Patch Changes

- Updated dependencies [90b7688]
- Updated dependencies [554fd24]
- Updated dependencies [90b7688]
- Updated dependencies [6bde343]
  - @fnndsc/menu@0.24.0
  - @fnndsc/salsa@4.0.3
  - @fnndsc/cumin@3.27.15

## 3.7.8

### Patch Changes

- Updated dependencies [c73c81b]
- Updated dependencies [1a2a0d0]
  - @fnndsc/menu@0.23.0
  - @fnndsc/cumin@3.27.14

## 3.7.7

### Patch Changes

- 1b93202: A large file downloads, and a file in a feed shared with you downloads (#1061). A file stream has no 30 s deadline any more: CUBE held a 3.7 GB DICOM's first byte for up to a minute, and the old deadline killed every attempt. A watchdog fails a transfer only after two silent minutes, and says so. A file in a colleague's shared feed is read through CUBE's file browser, which serves it where `/userfiles/` answers 403. `download` names the kernel's reason (a stall, a refusal, a file too large to read whole) instead of "Failed to download file", and a file over 256 MB is never read whole into memory after a failed stream. ARGUS's DOWNLOAD streams through the daemon with its length in the header, so the browser draws its own progress and the daemon holds nothing whole.
- Updated dependencies [e29bf91]
- Updated dependencies [a0f0160]
- Updated dependencies [1b93202]
  - @fnndsc/cumin@3.27.12
  - @fnndsc/salsa@4.0.1
  - @fnndsc/menu@0.22.1

## 3.7.6

### Patch Changes

- 423971a: Making folders with parents never puts one over a file or beneath one, and missing parents no longer fail the command. `mkdir -p a/b/c` had made the folders and still exited 1, because looking up a parent that was not there left its complaint on the error stack. `mkdir` now goes through the backend's filesystem. fond's mounts gain `mkdirTree` (a folder and its parents in one step, as CUBE makes them), and the contract holds it: EEXIST for anything already there, ENOTDIR beneath a file. A mount without `mkdirTree` is walked one parent at a time. Under `-p`, something already there counts as done only when it is a folder; a file is `File exists`. salsa's `folderPath_holder` names the nearest thing holding a path or a parent of it. The fs views (`mkdir_render` and its kin) live in fond.
- a12c6fc: Nothing changes at the prompt: `ls` renders through fond, not chili, in every listing exactly as before (#1001). fond gains `grid_render`, `long_render`, `size_format` and `listingItems_sort`, and a listing look: the core's kinds (file, folder, link, mount) plus a backend's, each with its long-view mark, and how a name is coloured. Its one dependency is `chalk`. chili's `ls` views wrap fond with the ChRIS look: plugins, pipelines, and jobs with their status column, coloured by the colour configuration. brasa's listings render with the installed backend's look, or plainly when it has none. `VFSItem` gains `tags`.
- fb31bef: A folder and a file never share one path. CUBE lets them, and removing the folder then damages the file's record so every listing of the parent fails (CUBE #732). `mkdir` over a file answers `mkdir: cannot create directory 'X': File exists`, and beneath a file `Not a directory`. `touch` or a write over a folder answers `Is a directory`. `mv` onto anything that already holds the destination refuses (`Destination exists`). `cp -r` skips a file whose name a folder holds, with a warning. `rm` refuses a path that a folder and a file already share, removing neither. salsa's `pathHolders_find` names what holds a path.
- 1681476: A failed copy says why without the stack's internal markers (no more `cp: [StaticVfsProvider.cp …] | cp: …`). Underneath, every filesystem operation answers with a reason (#1001). fond adds the filesystem contract: `VfsErrno`, `VfsOutcome` and `vfsRefusal_text`, which keeps the shell's existing wording for each refusal. Mount operations (read, readBinary, write, mkdir, rmdir, rename, cp, and the new rm and rmTree) return an outcome instead of a boolean or `Result`. The dispatcher asks the fallback too, through its path resolver. fond also adds `MemoryVfsProvider`, a complete in-memory mount, and `VFS_CONTRACT`, the cases any mount must pass. salsa's mounts and dispatcher return outcomes, so its callers change (a major bump). A mount's own message travels as the reason, so every refusal reads as before. proc's unreachable `rm` becomes `feedJobs_cancel`.
- Updated dependencies [183aa7d]
- Updated dependencies [11853c6]
- Updated dependencies [ebd7b3e]
- Updated dependencies [27f3021]
- Updated dependencies [423971a]
- Updated dependencies [77a914f]
- Updated dependencies [3175b3d]
- Updated dependencies [a12c6fc]
- Updated dependencies [fb31bef]
- Updated dependencies [f6171f7]
- Updated dependencies [6752575]
- Updated dependencies [e1215ef]
- Updated dependencies [1681476]
  - @fnndsc/menu@0.22.0
  - @fnndsc/fond@0.3.0
  - @fnndsc/salsa@4.0.0
  - @fnndsc/cumin@3.27.11

## 3.7.5

### Patch Changes

- Updated dependencies [8d15909]
  - @fnndsc/menu@0.21.0
  - @fnndsc/cumin@3.27.10

## 3.7.4

### Patch Changes

- 5bb17f6: Nothing changes for chell, ARGUS or porter users: a listing entry's shape now belongs to menu, with an open type. `ListingItem` and `listingItemSchema` are menu's, so a backend can list its own kinds beside `dir`, `file`, `link` and `vfs`; fond's `VFSItem.type` opens the same way, and chili re-exports the type.
- Updated dependencies [e1deb53]
- Updated dependencies [5bb17f6]
  - @fnndsc/salsa@3.21.2
  - @fnndsc/menu@0.20.0
  - @fnndsc/cumin@3.27.9

## 3.7.3

### Patch Changes

- f6853fb: Asking chili for its version now prints the installed version and exits cleanly, through `chili --version`. It said 1.0.1 whatever was installed, then printed a CommanderError stack.

## 3.7.2

### Patch Changes

- d3618fb: chell installed from npm no longer prints "Could not load color config" before listings. chili's package now carries `config/colors.yml`, and a missing color file is reported once per process instead of on every call.
- Updated dependencies [df34da0]
  - @fnndsc/cumin@3.27.7

## 3.7.1

### Patch Changes

- ff80b59: A shared feed's `data` opens again. Listing a /proc link into a feed another user owns walked the owner's home asking for links, and that refusal, a side question, marked the whole `ls` an error though its listing came. chili's path walk no longer leaves its link probe's refusal on the error stack; it remembers the parent it could not read instead. When a listing then fails, `ls` says so after the reason (`ls: links in '/home/<owner>' could not be read; the path was walked as written`), because a link there, unseen, may be why the path was not found; when the listing succeeds nothing is said. ARGUS's files panel draws a listing the kernel sent even when the command is marked an error, and a refused press reads every line the kernel said, so the note reaches the bar too.

## 3.7.0

### Minor Changes

- 32e3919: `ls -l` shows a feed's tags (#831, slice 1c): a long listing that holds feeds (`feed_N` rows, as in `/proc/jobs` or `~/feeds`) prints each feed's tags as `#tags` after its title. The tags come from one map for the whole listing — the user's tags, then each tag's feeds — so a thousand feeds cost as many reads as the user has tags, never one per feed; the map is kept a minute and forgotten whenever a tag is added or removed here. A listing with no feed in it reads nothing.

### Patch Changes

- Updated dependencies [1c8b92d]
- Updated dependencies [e20fb09]
- Updated dependencies [ddbd551]
- Updated dependencies [32e3919]
- Updated dependencies [59399fe]
  - @fnndsc/cumin@3.27.0
  - @fnndsc/salsa@3.21.0

## 3.6.7

### Patch Changes

- 3320487: salsa: a touch carrying content REWRITES the file it finds.

  CUBE's upload does not replace. Uploading over a path that already held a file left the OLD content in place and still reported success, so anything written to the same path twice kept its first version forever — the surface's own cohort file was written on every change and had not changed since the first one. Content given for a path that already exists is a rewrite: the file there is removed first, and a removal that fails is reported instead of written over.

  chili's readout was the second half of the same lie. A touch that carried content now says it WROTE the file rather than created it, so replacing an operator's file never reads as making a new one.

- Updated dependencies [e74ce1d]
- Updated dependencies [3320487]
- Updated dependencies [a010cb0]
- Updated dependencies [7bba167]
- Updated dependencies [43b9440]
  - @fnndsc/salsa@3.18.2
  - @fnndsc/cumin@3.23.0

## 3.6.6

### Patch Changes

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

- Updated dependencies [f5c16fe]
- Updated dependencies [ec3ef9f]
- Updated dependencies [5a339f0]
- Updated dependencies [17964a9]
  - @fnndsc/salsa@3.13.0
  - @fnndsc/cumin@3.18.0

## 3.6.5

### Patch Changes

- 14f8ee8: Deletion works from any context. `rm` no longer depends on the session's
  current directory or a prior listing: `files_delete` anchors at the target's
  parent folder and loads its collection itself, and chili's `rm` passes that
  parent explicitly. New path-addressed deletion API: cumin
  `folder_deleteByPath` and salsa `folderByPath_delete`, which return only
  once the CUBE confirms the folder no longer resolves. Context writes are
  ordered after session-filename resolution, fixing a fresh session's first
  `cd` intermittently losing its value.
- 4da2673: POSIX rm -f semantics: a missing operand under `-f` is success, not an
  error, making remove-then-recreate scripts idempotent.
- Updated dependencies [14f8ee8]
- Updated dependencies [69b0617]
  - @fnndsc/cumin@3.11.0
  - @fnndsc/salsa@3.7.0

## 3.6.4

### Patch Changes

- 5285bd5: Cast burndown to the adapter floor. The wire contract gains the pipelines
  surface (`pipeline_get` with piping items and plugin metadata handles,
  `pipelineSourceFilesPage_get`); salsa's pipeline modules, feed joins, and
  brasa/chili call sites migrate onto typed accessors and honest converters.
  The repository's `as unknown as` count is now 2, both inside the licensed
  adapter seam, and the CI ratchet holds it there. chell progress bars also
  draw on the renderer's configured stream instead of assuming stdout.
- Updated dependencies [5285bd5]
- Updated dependencies [919648f]
  - @fnndsc/cumin@3.10.0
  - @fnndsc/salsa@3.6.1

## 3.6.3

### Patch Changes

- 9ed47ad: Fix titled tables narrower than their title: negative padding computations threw a RangeError that replaced the entire table with "Error generating table". Title width now clamps, truncating gracefully at any table width.

## 3.6.2

### Patch Changes

- 66bc932: Add ChELL group membership commands and include current CUBE usernames in the
  live `/etc/group` projection.
- 8ec8a4b: Add explicit, command-scoped CUBE elevation with `sudo <command>`. The active surface collects an administrator identity and hidden password; a temporary CUBE client runs only the nested command, then the normal session is restored. Group membership and plugin registration now suggest a copyable `sudo` rerun after an authorization failure, and plugin registration no longer owns a separate interactive admin prompt.
- d0ac04f: Preserve failure causes and tighten cache contracts. Errors that were replaced by generic messages now carry their real cause: controller and handler creation failures name the underlying error instead of "no ChRIS context", `cat` shows the actual fetch failure, docker command failures surface stderr detail, context-set errors actually print, settings load/save failures are announced instead of silently using defaults or losing changes, unreadable berth and discovery files are named instead of reading as "no daemon", token-file read errors are distinguished from the logged-out state, and resource deletes report why they failed. Every remaining deliberate error absorption now carries a dated adjudication comment. Cache contracts: the PACS provider's decoded-query cache caches settled results only and is size-bounded; the object-context factory gains an eviction hook (`objContext_evict`) for deleted plugin or feed ids; `mv` and `cp` invalidate the whole affected listing subtree; and a new PACS query invalidates the cached `/net/pacs/queries` listing so it appears in the next `ls` immediately.
- 50e9bb1: Make CUBE group membership commands name-first and batch-capable. `group members`, `group inspect`, `group adduser`, and `group removeuser` now accept an exact group name or a numeric ID; add and remove accept multiple usernames, report every result, and make already-satisfied membership changes successful no-ops.
- d0ac04f: BEHAVIOR CHANGE: failures no longer read as empty results. Commands that previously printed nothing and exited 0 when a fetch failed now report the error and exit non-zero, following the codebase's `Result<T>` pattern throughout. Affected surfaces: listing a PACS study or series that does not exist errors instead of showing an empty directory; `store list`/`store search` and `compute list` error when the store or CUBE is unreachable instead of showing no entries; plugin registration no longer defaults to the `host` compute resource when the compute fetch failed; `rm` on a feed fails when running jobs could not be cancelled instead of claiming success; a recursive scan that cannot list a subtree reports the exclusion instead of silently omitting it; batch job-status gaps and disconnected status fetches push visible warnings; the native VFS distinguishes "folder absent" from "could not verify" so probe failures no longer masquerade as missing directories; `cp` fails when path resolution fails rather than proceeding with a guessed path; join-edge resolution retries after a transient failure instead of permanently recording no joins; and the remote client reports invalid daemon messages instead of silently dropping them. Exit codes are now truthful end to end: `ls` reports an error status when any listing fails instead of aggregating failures into success, and `chell -c` derives its exit code from the command's envelopes, so a failed one-shot command exits non-zero even when the builtin did not set an exit code itself.
- 0e92d4d: Persist and reconcile daemon `/proc` checkpoints, fix wildcard listing of
  virtual executables, keep remote admin prompts on their originating surface,
  add a Unix-style `id` builtin for the current CUBE UID/GID projection and group
  memberships, and make versioned-plugin help, parameters, and README output
  compose correctly through terminals, pipes, and redirects.
- Updated dependencies [2e60785]
- Updated dependencies [66bc932]
- Updated dependencies [8ec8a4b]
- Updated dependencies [d0ac04f]
- Updated dependencies [886f09c]
- Updated dependencies [50e9bb1]
- Updated dependencies [d0ac04f]
- Updated dependencies [22db63f]
- Updated dependencies [0e92d4d]
- Updated dependencies [590a943]
- Updated dependencies [fa81126]
  - @fnndsc/salsa@3.6.0
  - @fnndsc/cumin@3.9.0

## 3.6.1

### Patch Changes

- 6f0833a: Release the coordinated ChELL stack with deterministic `/proc` topology progress, complete visible-feed indexing, safe warm-up query gating, remote one-shot command completion, and refreshed daemon documentation.
- Updated dependencies [6f0833a]
  - @fnndsc/cumin@3.8.1
  - @fnndsc/salsa@3.5.1

## 3.6.0

### Minor Changes

- e43f42a: Delegating an unknown chell command to chili no longer stalls or floods the terminal with context-init errors when the current directory is a pure-VFS path (`/proc`, `/net`, ...). chili now registers its file-group and plugin-context commands without resolving any ChRIS context — each controller is created lazily, only when a command's action runs — so an unrelated command (or a directory that is not a ChRIS folder) pays no network cost and produces no setup-time error wall. chili also exports `commandNames_get()`, a cheap network-free listing of its top-level commands. In brasa, the "delegating to chili" notice is now emitted on the live sink before chili runs, so it appears ahead of chili's output instead of after it; and a command chili does not know (a typo, a host program) is reported as `command not found` without delegating at all.

## 3.5.0

### Minor Changes

- a0d3df5: chili's command layer no longer prints straight to the console. A new output seam (`screen/output.ts`) routes all command output through a swappable `ChiliWriter` — `chiliLog`/`chiliErrLog`/`chiliWrite` — whose default delegates to the process console, so the standalone CLI is unchanged. A host captures a run's output with `chili_capture(fn)`, and `run_capture(argv)` runs a single command with its output collected as strings, so an in-process host (the brasa engine) can drive chili headless without a console monkeypatch.

## 3.4.0

### Minor Changes

- d69b086: Add sans-I/O rendering variants alongside the existing printing ones, so hosted surfaces can carry command output in an envelope rather than relying on the caller to capture `console.log`: `pluginParameters_manRender` (view), `PluginContextGroupHandler.parameters_listManRender` / `parameters_fieldsRender`, and `BaseGroupHandler.resourceFields_render`. The original printing forms are unchanged and still used by chili's own CLI.

## 3.3.0

### Minor Changes

- asciidoctor 3 → 4 (dependency-free, drops the deprecated glob/inflight chain); the man renderer's `browser_open` is now async. Removed the unused `node-fetch` dependency (Node ≥ 22 global fetch).

### Patch Changes

- Updated dependencies
  - @fnndsc/cumin@3.4.0

## 3.2.6

### Patch Changes

- Test coverage lock-in: global coverage ratchets raised and a 60% per-file floor enforced in CI. No runtime changes.
- Updated dependencies
- Updated dependencies
  - @fnndsc/cumin@3.3.0
  - @fnndsc/salsa@3.2.5
