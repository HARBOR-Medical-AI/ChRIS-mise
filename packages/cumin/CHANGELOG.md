# @fnndsc/cumin

## 3.34.0

### Minor Changes

- c07dc35: A feed with a cancelled job no longer reads as finished successfully, and says how many were cancelled and why. ChRIS cancels a job itself when it cannot start it, and a feed that lost some that way read `finishedSuccessfully`. It now reads `cancelled` in `proc feeds`, `feed tree`, `expect`, the runs list and the prompt's notes. `proc stat` and `feed tree` give the count and ChRIS's reason, a waited run names it, and in ARGUS the bar over an open feed and the facts of the job do the same.
- 94991ae: Find series by what they are called, across every study in ChRIS, and gather a cohort from the list. IMAGING STUDIES has a SERIES list beside STUDIES: type a word such as `mprage`, press GATHER on the series you want, and READ to see one in its study. On the console, `pacs series mprage` lists them, and `gather add @SER2,5` or `pacs series mprage | grep -i sag | gather add` picks from the list. The files of one series are now listed by `pacs images <folder>`.
- 491e345: List the imaging studies already in ChRIS, the latest first, without asking a PACS. The command is `pacs studies`; words after it narrow the list (`pacs studies brain mr`), and `--limit` says how many to show. The first use reads the latest studies and goes on to older ones behind the prompt; after that only new arrivals are asked for. The list is kept for each person in a file only they can read.
- 974946f: An imaging study opens in about two seconds instead of twenty or more, because ChRIS is asked about it once. `pacs study` shows a study's series and the same patient's other studies; `--look` also counts each series' images. `pacs series` lists one series' images in scrolling order. A path that may pass through links is also found faster, since its folders are asked about together, and a path among the imaging series is not asked about at all.

  Reading ahead (the index of jobs, what each feed holds, older studies) now gives way while a study is being opened, and a feed read that runs out of time stops asking ChRIS instead of going on behind. `pacs studies`, `pacs study` and `pacs series` run beside other lines instead of taking turns with them, and an image of a series just listed is fetched without listing its folder again.

### Patch Changes

- Updated dependencies [c07dc35]
- Updated dependencies [48e99b5]
- Updated dependencies [94991ae]
- Updated dependencies [491e345]
- Updated dependencies [974946f]
  - @fnndsc/menu@0.48.0

## 3.33.2

### Patch Changes

- Updated dependencies [b670db3]
- Updated dependencies [6522490]
  - @fnndsc/menu@0.47.0

## 3.33.1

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

## 3.33.0

### Minor Changes

- 311ba50: The /proc checkpoint writer says how much is on disk: the folder's bytes and the feeds saved, kept as it writes.

  `procCheckpointKeeping_get` now carries `bytes` and `feeds` beside `writtenAt` once anything is on disk; the folder is read once when the writer starts and tallied on every write and removal after, never scanned for a readout. `procCheckpointKeeping_listen` hears each change. `pluginInstancesPage_get` takes an optional timeout, and `INSTANCE_PAGE_TIMEOUT_MS` (120 s) is the wait the /proc index gives one page of a feed's jobs.

### Patch Changes

- 19ed33f: The /proc index is saved to disk once its feed list is read, not only when the global sweep of every job ends.

  An identity that sees every feed on a CUBE of a million jobs sweeps for days, and a daemon stopped inside that had written nothing at all; a restore of the partial checkpoint walks the remaining feeds one at a time, each kept as it lands. `procCheckpointKeeping_get` says whether the index is kept, when it was last written, or what a failed write said; a failed write is pushed on the error stack instead of being swallowed.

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

## 3.32.2

### Patch Changes

- Updated dependencies [1c4b6a5]
  - @fnndsc/menu@0.44.0

## 3.32.1

### Patch Changes

- Updated dependencies [65a708f]
- Updated dependencies [a962fb5]
  - @fnndsc/menu@0.43.0

## 3.32.0

### Minor Changes

- 8cd9433: A shared feed whose folder CUBE refuses says Permission denied and who can fix it, never an empty pane. When a path under someone's `feeds/feed_<id>` lists as absent, the native mount asks CUBE for the feed and then for the folder the feed names; a 403 there is reported as `Permission denied: feed_<id> "<name>" is shared with you by <owner>, but CUBE refuses its folder (filebrowser <id>); <owner> can share it again`, in place of "No such file or directory" (CUBE's path search hides a refused folder as if nothing were there). cumin adds `HolderClient.feedFolder_refusal` and `feedShareRefusal_say`. ARGUS draws a place that would not list in the pane's field, ACCESS DENIED for a permission refusal and COULD NOT LIST otherwise, with the session's words whole and the row marked: inside a node's overlay the refusal used to land on a state line the overlay does not have, so opening a node's `data` link there did nothing visible.

## 3.31.1

### Patch Changes

- 0fb688c: Close Round 4 S1 findings, redirect/pipe status propagation, and daemon/porter liveness guards.

  How: ARGUS honours `?ws=` only when `__ARGUS_DEV__` is active, keeps dormant group snapshots in `sessionStorage` without canvas thumbnails, and clears `sessionStorage` and `argus.*` `localStorage` keys on `LOG OUT`. `stratus` cluster teardown sweeps unattributed `openshift-tags.*` block volumes only when the compartment is the cluster's own (`clusters/<name>`). `chili` resolves only the parent path (`entry: true`) in `files_rm` and `files_mv` so links are removed or moved as links rather than their targets, refuses `<group> delete <searchable>` when `<searchable>` parses to zero `key:value` filters, and applies `.exitOverride()` to nested Commander programs. `brasa` propagates command failure status through `>` / `>>` redirects and `|` pipelines, refuses unresolved references before truncating a redirect target, and checks `surface_get()` in `capability_require`. `cumin`'s `pacsRetrieve_delete` falls back to `apiRoot_read(client)` when `auth.cubeUrl` is absent. `calypso` attaches error listeners to client WebSockets and host pipe `stdin` streams, and `porter` catches detached recovery/settle promises and bounds `docker exec` by a 10 s timeout and 1 MiB output limit.

## 3.31.0

### Minor Changes

- 730da29: cp and mv put things where a shell would, and several sources go only into a folder proved to be one first.

  The mount alone chooses where a copy lands: `cp -r src dest` makes `dest` the copy when nothing is there, `dest/src` when `dest` is a folder, and when `dest/src` is a folder already its children merge into it create-only (a child held there is refused and said), never `dest/src/src`. brasa hands the destination over as written, with the name the source was written with before any link on it was followed (fond's `CpOptions.name`), so `cp -r mylink backup/` gives `backup/mylink` holding what the link points at, and `cp -r . dest` or `cp -r /home/ada/study/. dest` is named after the folder `.` stands for. That name is one component, which the mount checks: empty, `.`, `..`, a slash or a NUL is `EINVAL`, and the path it makes must sit directly inside the folder chosen. A PACS series copied into a folder lands at `results/Series_<uid>_<desc>`, one level down, as its help says. Since PACS always lays series out under the destination, it settles the destination before anything is retrieved: a folder there is copied into; nothing there, directly in a folder, is made create-only (a folder that turns up before it is made is `EEXIST`), so `cp -r …/Series_X results/` with `results` absent makes it as before; a file, a name two holders share, no folder above it or a proof that failed refuses with its errno and nothing retrieved. With `intoFolder` the folder must be there already. The destination is proved one folder again after each series is retrieved and before it is copied; one lost meanwhile ends the copy with what happened (`1 of 2 series retrieved, none copied; the rest not retrieved`) and retrieves nothing more, and so does one lost while a series is copied, proved again once that copy fails. A series CUBE already holds, copied to a folder inside the one it is registered in, is `EINVAL` before the destination is made or anything retrieved, the registered path resolved as the copy resolves it (`…/SE1/` is `…/SE1`); when that register cannot be read, the copy is refused whole with `EIO`, whatever the destination, nothing made or retrieved, saying why and to try again. A destination PACS made for the copy is left when no series went into it whole, and the failure says only what the copy did (`results was made for this copy, and this copy wrote nothing there`).

  `cp` and `mv` with several sources, with `-t` or `--target-directory`, and `mv` with a trailing slash, prove the destination one folder once, before anything is copied or moved: nothing there, a file or a link, a folder and a file sharing the name, or a proof that failed refuses the whole command, says the target and why, reports every source not done and exits 1. A mount that does not take entries into a folder (the tag projection) is refused up front the same way; a one-tag rename is asked of it as before. With the folder proved, each act is asked with fond's `CpOptions.intoFolder` (or `RenameOptions.intoFolder`), and the mount refuses anything but one folder there with nothing written (`ENOENT`, `ENOTDIR`, `EPERM`), so a destination replaced after the first proof is caught too. A provider says whether it honours this with `intoFolderOffered` (the native mount, the memory mount and PACS do), and the dispatcher answers `intoFolder_offered(path)`.

  The dispatcher checks every path a mount is about to write once the mount has settled it (`CpOptions.finalPath_check`, `RenameOptions.finalPath_check`): a path another mount owns, or one below a folder of mounts, is `EXDEV`, and a copy into what is copied, judged on resolved paths and through an alias, is `EINVAL` (PACS's own copy and a copy of the memory mount's `/` included). A copy within one mount is that mount's to make or refuse, a mount that copies out included; PACS refuses a destination in itself with `EXDEV` before anything is retrieved, and a copy out of it into any mount but the store is `EXDEV` as before. PACS's copy answers with the errno of its refusal (`ENOENT` for a folder required and not there, `ENOTDIR`, `EPERM`, `EXDEV` for another mount's), not `EIO`. The native mount asks it of a copy's final path and of every entry below it, PACS of each series folder and everything in it, the memory mount of each entry it copies, and a move of the place it derives before it moves anything, so a folder named `etc` copied into `/` with `/etc` mounted never writes a hidden `/etc`, and a mounted subtree below a copy is left as it was.

  A file copied into a folder (named as the destination, or with `-t`) is stored only once that folder is proved one again after its bytes are read, so a folder gone meanwhile is never made again by the upload; one gone after that, by the time the store proves the file's own path, is `ENOENT` the same (salsa's `file_store` takes `folderRequired`, and an `absent` proof says `folderAbsent` when the folder above it is proved absent too). A copy of a folder carries the first proof of its root through the read of its source: a root proved free where a folder turns up before the copy makes it (CUBE answers that one was there, or that one is there with its maker unknown) refuses the copy with nothing written, an empty source included; once the source is read and before anything is written, the folder the root goes into and what holds the root's name are proved again, each through its own parent, so a folder gone meanwhile is never made again by the copy's first folder, and a name taken, or a file turned up beside a folder to merge into, refuses the copy with nothing written; a folder proved there for a merge is copied into only if it still stands. A copy that falls short says so as its refusal, with the first refused entry's errno (`EEXIST` for a name held, `EXDEV` for another mount's): the first entry not copied and why, how many of how many, and how many below a refused folder were never tried; a refused child folder, a refused or cut-short listing, a folder that could not be proved, a name two holders share and a link each count, and the copy fails. The memory mount copies create-only too: a file never replaces a file or a folder, and a held child is refused with what is below it kept.

  A listing of a CUBE folder that could not be read is never an empty folder or a missing one. salsa's `files_listOutcome` answers `empty` only for a first page received whole, a list of items with none in it and no count of rows the server did not send (cumin's `ChRISResource.firstPage_isWhole`), and a walk with rows whose pages count more than the server sent is answered `incomplete`, as one cut short is; a walk that fetched no such page, or a folder lookup that failed, is `refused`. `ls` of a folder returns no rows only when its three listings were each read and empty; a refused listing beside rows read is said and the rows kept, and with no rows it fails with the reason. When no listing could be made, the folder is opened fresh, and one there is listed by its id, each of its three listings asked, a refused one said beside the rows the others gave (an error only when none gave any); only then is its parent asked, through the whole proof of the path, and only an absence proved there is "No such file or directory" ("Not a directory" for a file). Nothing in this answers from a cached listing or the memo of folder lookups. A folder of mounts whose store could not be read still lists its mounts, and the store's failure stays as the listing's diagnostic unless the store proves nothing is there; brasa shows a listing that said it could not read part of a folder with that reason, and no reader that keeps listings (`ls`, the refresh behind a stale listing, wildcard expansion, path completion) keeps it or announces it as whole, so the next `ls` reads it again; nor does any of them, `ls -d` and the leaf lookups through a parent included, keep a listing whose read began before a change to its folder (the cache's stamp is taken before every read). `ls` keeps the rows it read in its model and fails; `ls -d` says "No such file or directory" only under a parent read whole, and otherwise the path's own read's failure. A kept listing gone stale is no whole listing either: wildcard expansion and `ls -d`, and the leaf lookups `ls` makes through a parent, read the folder again rather than act on it. A wildcard over a folder not read whole, at any level of the pattern, or over a container that would not list (a folder, a mount, or a kind the backend's look holds others in, such as a stratus region), refuses the command before anything is acted on, with the read's reason; `berth anchor`, `berth close`, `gather add` and `grep -r` say such a folder instead of reading part of it as all of it; `gather add` takes a path's kind from its parent's row for it, and a parent whose read was refused outright, or threw, is no proof of absence either. `ls` of several folders keeps each one's header, a partial one's included, and one whose parent cannot be read (a folder is what lists as one; `/etc` and `/proc` refuse a listing of one of their files as `Not a directory`, so `ls /docs /etc/passwd` draws `passwd` with the files, and a job's `note` or `title` is named from its feed's row), says what a partial one could not read under its name, and carries that reason in its model as `unread`; argus's files pane marks such a listing PARTIAL on its state line, with the STALE warning's look, and says per path what could not be read. Completion keeps only what a whole listing listed (never the names it offers at `/`, which it offers whether the root's listing was kept or read, nor the plugins alone as `/bin`), and runs its reads on an error stack of its own, so a TAB leaves nothing for the next command to say. A target folder whose proof throws refuses `cp` and `mv` with several sources whole, saying why.

- 02ad86f: A line ends with the status of the last command it ran, so `cd /nope || pwd` exits 0 and a script line like it goes on. The session's exit status is the one word on whether a line failed: each command of a list starts from a cleared status, a command that answered an error with no status set ends 1, a host command (`!…`) ends with its own code (128 plus the signal's number when a signal ended it, 143 for SIGTERM, here and on the daemon's host), a line or a command of a list that throws ends with the failing status it set or 1, and a list ends with the last command it ran. Everything that judged a line by "any error answered" now reads that status: `chell -c` and `chell -f` (each exits with the code its own line ended with, heard as the line ends, so a joblet settling afterwards never changes it), `play` and scripts, a capture (`X=$(…)`, judged from a cleared status; one that failed leaves the name as it was and ends with the command's own status, so `X=$(!exit 7)` ends 7), a joblet, the daemon's `result` status, a remote `chell -c` and argus's screens, the TD controller's included; an answer's errors are read only from a daemon that sends no status. A line that is stopped (STOP, Ctrl-C) runs nothing after the command it stopped, `a || b` and `a; b` alike, and a list it cut short ends with its failure, or 130; `play` starts no manifest line once a STOP is taken (one taken while the manifest is read runs or previews none, and fails a manifest with no lines, saying no command ran; one taken while the play gives the session its place back fails it too), and fails, though a question in the line was answered no first; a plain no still ends the play as a choice. A host command stopped on the daemon's host ends 130 though it then exited 0, and one stopped before it started never starts. With `-e`, a command that fails ends the list (not only one that throws) unless a `||` or `&&` after it guards it, as `sh -e` does.

  A password login that fails no longer ends the process: cumin's `connection_connect` rejects with what failed, in words (CUBE refusing the credentials, an untrusted certificate, an unreachable host), and the caller says it. A wrong password given to `connect` inside a session no longer ends the session or the daemon hosting it; `chili connect` run on its own still exits 1. The `debug` option of `connection_connect`, which only chose between throwing and exiting, is gone.

  `sudo` says a failure as what failed: a question that could not be asked as itself, a sign-in that failed as `could not sign in as <user>` with the reason (a refusal, a certificate, an unreachable CUBE), and a command that failed as the administrator as `sudo <command>: …`, never all of them as "authentication failed".

  A search CUBE refuses is refused. cumin's `resources_getList` used to ask again without the search and redo it on that one page by substring, so chili's `--search` and `files delete <field>:<value>` could answer, or delete, every substring match on one page; they now say CUBE's refusal. Nothing of the query before stays readable while CUBE is asked, so a refusal never shows the last query's rows, and a query that came back with nothing (a bounded or searched page that did not arrive) answers no rows: its rows are never read by asking again without the search. Only a resource whose last read named no search or bound loads its whole collection when its rows are read, so such a read that failed is simply read again; of reads that overlap, only the newest one's answer is kept, and an older one gives its own caller nothing (a walk it was part of fails rather than read the newer one's rows). cumin's `options_simplify` is gone.

  Removed, since nothing called them and neither could do what it said: salsa's `plugin_assignToComputeResources` (it wrote no assignment and answered true), and fond's `errorStack_configure` with cumin's re-export of it (the stack is made once, as imported, so it changed nothing).

- 767a66d: mkdir, touch, cp and a PACS CSV export write only where a whole listing proved the name free; a copy never writes over.

  Every check of "is this name free" decides on salsa's whole proof of the path, made fresh on the one client the act is bound to: the native mount's `mkdir`, `mkdir -p` (every folder on the way proved, up to the root), `write`, `cp` and `rename`, and salsa's `files_mkdir`, `files_create` and `files_touch`. A listing refused or cut short on a later page is never read as a free name, so nothing is made over a file the unread page held. A plain `touch` leaves a file already there as it is (the mount is handed a write that keeps what is there, fond's `WriteOptions`) and is an error over a folder or two holders; `touch` with content replaces through the proved swap. A copy is create-only: `cp -r` reads its source whole first (every folder's folders, files and links in full, each file then read by the id that walk gave it; a refused page fails the copy before anything is written), proves each destination folder whole once, and refuses and says each child already held there, with no upload, move or delete for it; a link in the source is said and not copied. `cp` of one file onto a held name is `EEXIST`. `net query … --csv` proves the folder it writes into (made only when proved missing), writes create-only unless `--force`, and with `--force` replaces through the proved swap, the original kept until the new table is at its name. salsa's `files_delete` deletes by id at CUBE's own address and waits to see it gone. `edit` binds the client its save goes to before it finds and reads the file, and `config write` before it resolves its path: a connection that changed refuses the save, and `edit` keeps the edit ("Your edits are preserved at …"). A gateway's 502, 503 or 504 to a delete or a move is no reply, never a refusal: a delete is followed until seen gone, a move asks where the item is, and nothing is asked again. The native mount's `holder_prove` proves fresh on the session's client, as the act it decides will. A test in salsa's suite walks the call closure of every mutation, through the type checker, and fails on any listing but the proofs and the strict listing. salsa no longer exports `pathHolders_find`, `folderPath_holder` or `FolderPathHolder`, and `files_create` and `files_mkdir` take no option to skip their proof.

  `upload` (and a berth's close) stores each file through salsa's proved create on one bound client: every folder it lands in is proved whole once, a free name is written create-only, a held name refuses that file and says so ("Not uploaded: a file already holds …"), with no twin beside it and no CUBE rename reported as done; inside a folder the operator agreed to merge into ("Merge/overwrite?", or a forced upload) a file one file holds is replaced through the proved swap, as the question said. `cp -r` proves its source one folder now, on the copy's client, and walks it and every folder below it by id there, never through the session's memo of lookups (a folder replaced at the path since is the one copied), and every file's bytes, `cp` of one file included, are read on that client. `mkdir -p` proves every folder on the way: a folder and a file sharing a name above the target refuse it (`EPERM`), a file there is `ENOTDIR`, and an `EEXIST` carries what the proof found (fond's `vfs_failHeld`, `held` on the outcome), so `mkdir -p` over twins, or over something CUBE said arrived, is "File exists", never an existing directory. A folder is made on the bound client only after it is asked again, after the folder list is read and immediately before the post; it counts as made only when CUBE's answer names exactly that one folder, and a 5xx or a post sent with no reply is settled by a fresh look at the path: a folder found then is there with its maker unknown (cumin's `FolderPosted` `present`, never `made`), which `mkdir` reports as there and says it cannot tell who made it ("Directory there: …", never "Created directory", its model `present`, not `created`, and no failure; fond's `vfs_okPresent` sets `present` on the outcome), and which `cp -r` takes as held, skipping what the source holds below it and saying so; an error the SDK raised before sending is an error, with no look. An `edit` whose read could not bind refuses the save and keeps the edit (salsa's `fileWrite_bind` answers null, never "bind now"); a feed's note or title saved through `edit` goes on the client it was read under, asked after its lookups and immediately before the change (fond's `WriteOptions.identity`), and a projection that keeps its files itself is unaffected. `net query … --csv` says every warning its write left (a table kept at a recovery name) and forgets the listings a write that failed part way may have changed. A move answered 502, 503 or 504 says "CUBE answered 503", not "CUBE gave no reply"; it is followed as before. A proved swap whose proof of the name throws once the original is set aside proves nothing, and the error names where the original and the new content are; a removal of the set-aside original that throws once the new content is at its name leaves the write done, with a warning naming the original's path.

  `chefs upload` and `path upload` store each file through the same proved plan, create-only, keeping where each puts a file: a held name refuses that file, and nothing is posted onto it (salsa's `files_uploadPath` and `uploadPlanCreateOnly_make`; cumin's `uploadLocalPath` walks the local tree and hands each file to the caller's store). `upload --force` of one file onto a name one file holds replaces it through the proved swap, as a merge does; a folder, twins or a link there still refuse. An upload tries a file again only when nothing that could change CUBE was asked: a failure after an upload whose POST left, a move or a delete (a replacement at its name but not seen there, or a look that threw) is final (cumin's `TransferFinalError`), whether it was returned or thrown, so no second staging file is posted, and the error names where the original and the new content are; an upload that failed before its POST left (no connection made, the connection changed) changed nothing and is tried again (cumin's `HolderClient.file_uploadReceipted` tells its caller when the POST left). A cancel that comes while such a final failure is in flight reports it, with its words, and cancels only what had not started. `UploadPlan.file_store` reads a path written without its leading slash from the root, as `file_tryStore` does. An upload's destination folder and target are read as every proof reads them: a row listed twice is one holder, so a file listed twice is replaced in a merge as one file, and two folders at a target refuse the upload, with no merge asked. `chefs upload` of a local folder names each nested folder once (`study/series/scan.txt` to `/dest` lands at `/dest/study/series/scan.txt`; cumin's `localPath_upload`), reads the local path as written, as the shell would, and lands a folder under the last name of its path resolved (salsa's `files_uploadPath`: `study/old/..`, or `..` itself, lands under its own name, never above the destination; a folder written with `.` last, `.` itself included, puts its contents in the destination, as before), and places nothing but below the destination: in cumin's walk a folder with no name of its own (the root, or `..` not resolved), or a local entry named `..` or holding a slash, is refused and said. A merge agreed into a folder is scoped to that folder read from the root, as each file is (`/dest/./study` is `/dest/study`). cumin's boolean `chrisIO.folder_create` answers true only for a folder made: a folder there after a post CUBE did not answer is an error that says who made it is not known. `mkdir -p` proves every folder on the way up to the root, the parent already there included, each exactly one folder, and a folder already there is taken as one (salsa's `files_mkdir`, a placed write's parent, `mkdir`'s parent, `mkdir -p` of the folder itself) only on that same proof of the way above it: `mkdir -p` of a folder under a folder and a file sharing a name is `EPERM`, never an existing directory. `cp -r` settles each source folder's names before it writes anything: a holder listed twice is one, and a name two holders share (two files, a folder and a file) is refused and said, with nothing written for it or below it (salsa's `sourceTree_walk` answers a `SourceTree`).

- 59ddcbd: rm, rmdir and mv act only on what a whole listing proved holds the path, by its id, and say when CUBE did not finish.

  What holds a path is proved on every row of the parent's three listings: a row not directly inside the parent, one with no name, or one with no usable id fails the proof, a link CUBE lists twice is one link (twice at two addresses fails the proof), and a walk the server's own count calls short is never read as empty. The proof answers held, ambiguous or absent, or an error (ENOTDIR when a file is on the way). A folder, a file and a link are then removed and moved by id, at CUBE's own address for that id, built from the client's API root (`filebrowser/<id>/`, `userfiles/<id>/`, `filebrowser/linkfiles/<id>/`): no address a listing or a search row gave is asked, a row naming another origin, route or id is refused with no request made (the refusal names the row's origin and the route, id and origin expected, never a user, password, query or fragment), no request follows a redirect, and every request waits at most 30 s, chrisapi's own default. An older CUBE's rename field is still tried second for a file, only when CUBE says it did not read the first. Nothing lists the parent again or looks an id up in the last page of a collection, so `rm -r` works in a folder of more than a hundred. An answer at an item's own address counts only when it is exactly one item, its id a number equal to the one asked and its path usable; anything else is an error, and no move is asked on it. The proof, the act and every question after it go to one client, the session's when the proof began, and a proof an act is made on finds each parent fresh on that client (CUBE's search for the folder at the path, then its three collections read whole by that folder's id), never through the session's memo of folder lookups, which may name a folder since replaced at the path; a proof made only for showing may still use the memo; it is asked to be still the session's after each lookup and immediately before each request that changes anything, so a connection that changed refuses the act, an older CUBE's second rename request included. A removal is done only when the thing removed answers gone, asked of it alone once per interval until the deadline, which holds during a question too (none is begun after it, an answer that came after it is not taken, and one still out is aborted): a folder, a file or a link is gone only on CUBE's 404 at its own address (200 is there; a denial, any other status or no answer is unknown), and a search is never the evidence, since CUBE filters what it finds by who may see it. Otherwise it ends as "accepted, not confirmed" (errno `EINPROGRESS`): brasa's `rm` exits non-zero, not counted as removed and marked `unconfirmed` in rm's model, cached listings forgotten all the same, and exactly one DELETE asked. A DELETE that got no reply (a timeout, a lost answer) was asked and is not known: it is followed the same way, to removed or `EINPROGRESS`, never reported as a refusal; only a definite non-2xx answer refuses. A move that got no reply asks where the item is, and is done only when it is seen at the new path. chili's `rm` still exits 0 on an accepted-not-confirmed removal, though it reports it. `rmdir` asks the folder, by id, whether it is still the one at the path before and after its emptiness is read, and reads that emptiness of the folder's own three collections, by its id, never of what a path names now. `folderByPath_delete` follows the same rule. fond's dispatcher gains `holder_prove`, resolved as the operation it allows is resolved and an error (never an absence) for a path under a folder of mounts, one nothing serves, or one that resolves to a path another mount owns (`EXDEV`, as `rm`, `rm -r` and `rmdir` answer it too, so `rm -f` of such an alias is no success), and brasa's `rm`, `rmdir` and `mv` decide on it; a mount with its own verbs and no proof, such as `/proc/tags`, is asked directly as before. A rename with an operand under a folder of mounts is refused (`EXDEV`), and each operand is owned by its canonical name as proof and removal own theirs, so `/work/../mnt/team/report` is the team mount's (`EXDEV` from anywhere else). A move proves its source, destination and the place the entry takes once, chooses the final name in salsa's `path_move` alone, refuses a destination that is the source or lies inside it (`EINVAL`, on the memory mount too, which also refuses a held destination with `EEXIST` now), moves a folder only from the path it was proved at, and moves the proved holder by id; a link is not moved ("remove it and make it again"). chili's `mv` and `rm` hand their paths to salsa and decide nothing themselves, and chili's published `commands/fs/edit` module is removed. brasa's `edit` and `config write` save through salsa's proved replace (`file_write`), once, for a new document and an existing one alike, so the original survives every failure. The write binds the session's client at its start and makes its proof, upload, moves, lookups and cleanup on that one client, asking before each change that it is still the session's, the upload's post included: the upload goes to CUBE's own address for user files, built from the client's API root (`userfiles/`), never one the root's answer advertised, and follows no redirect (one is refused, naming only the origin expected); a connection that changed stops the write, undoes nothing, and names where each copy is, and `edit` keeps the edit in its private copy ("Your edits are preserved at …"). A failed write says its error as the reason, never a warning left after it, and every warning is shown, on success too, so a hidden `.name.mise-old-…` copy left behind is named. cumin gains `HolderClient` (`chrisIO.holderClient_bind`) with the acts by id (a delete answers `DeleteAnswer`: `accepted`, `unanswered` or, for a folder, `absent`), `folder_isEmptyById`, `holder_isGone`, `folder_openFresh` and an upload on the bound client, and `resources_getWhole` keeps each row's address when asked. salsa's `pathHolders_answer` and `pathHolders_prove` take the bound client for a proof an act is made on, and `folderEmptiness_prove` now takes `(acts, folder)`: the bound client and the proved folder, asked by its id.

- 139ec23: An answer from CUBE is checked before it is used: a missing or mistyped field fails by name, not later. A field a caller reads without looking must be there and be the kind that is read. Until now the adapter handed an answer back as whatever type its caller named, and a missing id or a string where a number is read went on to fail somewhere else, or not at all. A failure says which field of what was wrong (`CUBE answered a feed whose id is missing, where a number is read`) and never prints the value. A list fails whole on its first bad row and names the row: no listing is returned short by rows it does not mention. Data that is absent is still an empty list; data that is there and is not a list is now an error and no longer an empty list.

  **Incompatible for callers of three exported functions.** `listData_get`, `itemData_get` and `items_get` each take a second argument, the shape, and take no type argument: `listData_get<Feed>(list)` becomes `listData_get(list, shape_build<Feed>('a feed')(['id', 'number'], ['name', 'string']))`, and `shape_object<T>('a thing')` asks only that each row be an object. `shape_build`, `shape_object`, `shape_nullable`, `ShapeError` and the `Shape` type are exported with them. The old one-argument form does not compile.

  In menu, `progressKindSchema` and `progressUnitSchema` are typed as what they yield: the enum or `undefined`. They already parsed an unknown value to `undefined`, while their type claimed the enum.

  Fields that CUBE may answer as null are typed so: the optional text and number fields of `PluginInstanceData`, `PluginData`, `ComputeResourceData`, `InstanceParameterData`, `PipelineRecord` and `PACSQueryRecord` are `string | null` or `number | null` where they were `string` or `number`, and each is held to its kind when it is there. A caller that passed one on as `string | undefined` now has to say what null becomes. `plugin info` no longer shows a null title, description, authors, documentation or category. `shape_build` takes only an object's type. A page whose `data` is there and is not a list, a served item with no data, and a list with a hole in it are each refused where they were read as empty or passed over.

  A plugin instance, listed or read by itself, is held to its id, its feed's id, its plugin's name and its parent's id; a row without them was handed on as a job with no number. A pipeline is held to what one is before it is kept for a later read. Creating a PACS query fails when CUBE gives no receipt with a numeric id, where it answered a query with no id. A feed note with only a title is read as before. `shape_build` and `shape_object` do not take a list's or a function's type.

- f8b18cc: Administrator and login tokens go only to the CUBE you connected to, never to where it redirects.

  Administrative requests (local accounts, plugin registration) went to whatever administrative address CUBE's root advertised and followed any redirect, so a hostile CUBE, or anything able to redirect, could collect the administrator's token. They now go to the advertised address only when it shares the API root's origin, refuse it otherwise before anything is sent, follow no redirect, and treat a redirect as a refusal. `plugin_registerWithAdmin` now posts through the same administrative upload. Reading a file shared with you (through CUBE's file browser) now sends your token only to CUBE's own origin: a file address CUBE names elsewhere is refused before anything is sent, and neither the listing nor the download follows a redirect. Porter's read of who a token is (berth sessions) likewise follows no redirect (#1562).

  These requests now go through one guarded request: logins (user and administrator), the token check, discovery of the administrative address, administrative requests, uploads, file lookups, and the bytes of your own, PACS and pipeline files. Other chrisapi calls (folder moves and deletions among them) still go through the chrisapi SDK and are not covered. Each guarded request is held to the origin of the API root the client was made with (no address with a username or password in it), follows no redirect, and releases the body of anything it refuses. It picks a proxy per address exactly as chrisapi's axios does (`HTTPS_PROXY` for https, `HTTP_PROXY` for http, `NO_PROXY` matched the same way, by `proxy-from-env`); cumin now depends on `undici` and `proxy-from-env` for this. A file whose download address is blank is refused rather than read from the API root, and a file's size is still reported when its download address is refused. A download no longer has a whole-transfer deadline: it fails only when CUBE falls silent, which now also ends the request, and destroying a download stream mid-read abandons the request.

  How long CUBE has to begin answering: 30 seconds for most guarded requests; up to 120 seconds to discover the administrative address, so an administrative command against a CUBE that does not answer waits that long before saying it lacks administrator access; 30 seconds in all for the token check; 10 minutes for a PACS file; and no limit for a download stream (`file_downloadStream`) or an upload, which are watched for stalls instead. When your own copy of a file is refused (403) and the file browser's is refused too, the 403's reason is the one you see.

  A file is looked up by id at CUBE's own routes under the configured API root (`userfiles/<id>/`, `pacs/files/<id>/`, and `pipelines/sourcefiles/search/?fname_exact=…`), not at whichever collection CUBE's root advertises. The login address is resolved below the API root, so a root given without a trailing slash cannot name another host; a query or fragment on the root is dropped. An administrative address, cached or advertised, is checked against the API root before any administrative command proceeds, and a blank or foreign one counts as no administrator access. A refused login says only its HTTP status, never what CUBE answered; a token check answered with a redirect is reported with the redirect's status.

  API changes in cumin: `ChrisIO.file_upload` (with its rename-on-collision, which used addresses CUBE advertised) and the unused `dummy_upload` are removed; use `file_uploadReceipted`. `authToken_get` (which takes the API root as an optional fourth argument), `apiRoot_parse`, `files_list` and `fileById_read` are exported; `FileBytesSource.getFileBlob` now resolves to an `ArrayBuffer` and `getFileStream` to `{ data, headers }`. Salsa's administrator login uses `authToken_get` and follows no redirect, and salsa reads the API root with `apiRoot_parse`.

- 4ea7c28: Internal: exports no package in the stack calls are removed; nothing anyone runs changes.

  - calypso: `nonce_isValid` (the daemon's own instance check, `INSTANCE_QUERY` in `instance.ts`, stays), `consoleCage_isActive`, `token_writeFile`.
  - chili: `colorConfig_get`, `files_downloadManyWithProgress`, `rate_format`, `chiliWriter_set`, `chiliWrite` and the writer's `write` member, `json_render`, and the plugin input-format detection (`PluginInputFormat`, `DetectedFormat`, `input_detectFormat`, `pluginNameAndVersion_extractFromImage`, `pluginName_extractFromImage`).
  - cumin: `ChRISPACSRetrieveGroup`, `identityScope_passed`, `feedShares_list`, `chrisVersion_get`, the package's own `main()`, `queryIndex_note`, `pipeline_forget`, `pipelineMemo_count`.
  - fond: `FinalPathCheck`. menu: `ListingItemKind` and `LISTING_ITEM_KINDS`. stratus: `STRATUS_SEGMENT_KEYS`.
  - salsa: `computeResources_list`, `computeResources_listAll`, `job_feedID_get`, `identifyingField_find`, `STOOD_IN_FIELDS`, `criteria_standIn`, `pipelines_listAll`, `dictionary_formatAsCLI`, `plugin_searchPeersByImage`, `storeImport_isSupported`, `feedStatus_refresh`, `files_copy`, `files_copyRecursively` (`path_copy` and the PACS copy's `files_copyTree` remain), and `procTopology_reconcileFeeds` with the scoped reconciliation only it started.
  - brasa: `builtinCommand_descriptionGet`, `pacs_tagValueExtract` (cumin's `tag_extractValue` is the one unwrapper), `path_resolvePure` and `PathContext`, `stackBanner_build` and `stackBanner_compose` (`stackBanner_rows` remains), `shellArguments_pathnameExpanded`.
  - chell: the unused `bootsequence_printIntroPanels`.

- 12fd337: After `connect` as someone else, a logout or a `sudo` command, nothing kept for the identity before is shown or reused. Where a link leads (salsa's path mapper, and which parents its walk could not read), a PACS query's decoded answer, a DICOM file's header and the pipeline package store (`/usr/share/packages`, and the diagrams drawn from it) are each emptied when who is connected changes, are neither read nor filled by `sudo` work or by work begun under an identity since replaced, and refuse a fill whose identity changed while it was out, whether or not the work was begun in a scope. The package store is kept per identity (`user@url`) instead of per CUBE, since CUBE shows a locked pipeline only to its owner: its key is who the connection is authenticated as (after a change of identity, the name that change was made with; before any, the saved login the connection was initialised with, while a usable token of its own is held), never the selected context, which outlives a logout and may name another user. An identity with no file of its own (a first run, or one whose store was kept under the CUBE alone, which is never read) is swept by the daemon's warm-up, a restored topology included, and until the registry has been read whole `/usr/share/packages` is listed as partial (shown, never cached), so it recovers without a manual command. A file with a row that cannot be read is shown for what it holds and swept again. A sweep is built apart from the store and published only when it read the registry whole, every listed manifest included: the store becomes exactly that pass (a pipeline no longer listed is dropped, and the kept listings of `/usr/share/packages` go when its pipelines change) and the file is written when it differs, a whole empty registry included; a pass that is not whole leaves the store as it was and writes nothing. A write that failed leaves no temporary file and is made again by the next sweep, and the warm-up's sweep runs beside the topology walk, never holding it. `pipelinePackages_restore()` now says whether the store is whole. cumin's connection gains `savedLogin_name()`, and its first client's CUBE is the one read with that saved login at startup; cumin gains `pipelineRegistry_read()`, which says whether the listing was whole; the listing cache's `cache_set` says whether it kept the listing, and brasa's `ListingCache.cache_set` now returns that boolean (a breaking change for a backend's cache). cumin's object-context factory no longer keeps plugin and feed groups: each is made with the client current for the work that asks, and `objContext_evict` is removed (a breaking change; nothing outside cumin called it). In brasa, a surface's file read, stream and write run as a piece of the session's work as a completion does; a listing revalidated behind a stale serve runs as work of its own begun under the session at launch, and repaints surfaces only when the cache kept it; a PACS server name is resolved from the server list each time rather than remembered; and the cohort folders known to be made are neither trusted nor marked by `sudo` work and are forgotten at a change of identity.
- 0e565a4: Whoever is connected now is who every request is made as, and whose answers are kept. A transfer made under `sudo` no longer leaves later transfers running as the administrator, and after `connect` as another user, or to another CUBE, nothing is sent with the first user's token or answered from what the first user was shown (`/bin`, listings, the job tree, tags, PACS facts, the query index). Logging out drops the client as well as the token.

  How: cumin's transfer, feed, plugin, resource and file-browser classes ask the connection for its client each time and keep none. A change of identity (a login, a context that names another user or CUBE, a logout) is numbered, in `@fnndsc/cumin/identity-epoch`: the caches empty themselves at each change, take a fill only from work begun under the identity now connected, and neither answer nor keep anything for work done as another user. A line of input is begun as one such piece of work through a new optional `Backend.work_run` in brasa, and the boot warm-up is another. Checkpoint watchers and the query index's flush at exit stop writing under an identity's name once another has connected.

  Also: two downloads at once each report their own reason when CUBE refuses them; a folder's record is kept under one spelling of its path (`home/a`, `/home/a` and `/home/a/` are one), and deleting a folder by path no longer waits out its timeout on a remembered copy; two commands captured from chili at once no longer take each other's output; and a pause in a VM build no longer leaves a listener behind on the build's signal each time it ends.

### Patch Changes

- 1d13ae8: A save that fails part way no longer loses the file: the old content stays until the new content is seen in its place.

  Rewriting a file removed it and then created it again, two requests, and a failure of the second left nothing at the name. Now the new content is stored beside the old under a staging name, the old file is moved aside, the new one is moved onto the name, and only then is the old one deleted. Each step acts on a file by its id; after a move that reports an error the file is looked up before anything is undone, since the move may have happened; nothing is moved onto a path that is not proved free; and where it is not known which file is where, nothing is removed and the error names the paths. cumin gains `file_uploadReceipted`, which answers the stored file's id and path, and `file_locate`, which answers where a file is by its id. Whether a write is a first write or a rewrite is decided on proof of what holds the path: a folder listing that failed or was cut short stops the write, and so does a folder, a link or more than one holder at the name. A file is moved or deleted by its id only once it has been seen at the path it was put at, so one that another writer has since moved is left alone. And cumin's `file_moveById` tries the older rename field only after CUBE refused the newer one outright (HTTP 400), never after a reply that was lost.

- 10f9359: A token is printed only to a terminal, a saved token is its owner's alone, and the shell's history holds no secret. A daemon whose output is not a terminal (a log, a journal) names the berth record that keeps its token, not the token. The saved CUBE token is written at 0600 in a 0700 folder, and one saved looser before is tightened when next read. The shell's history moves from `.chell_history` in whatever folder the shell was started in to `$XDG_STATE_HOME/chell/history` (else `~/.local/state/chell/history`), private from its first line; an old `.chell_history` in a checkout is left as it is and no longer read. A line is kept with the value of `--password`, `--adminPassword`, `--token`, `--auth-token`, `-p` on `connect`, a password inside an address and a `token=` replaced by `***`; a password typed at a hidden question is never recalled by the up arrow.
- 93ad44c: A listing filtered on this side no longer stops at the first page: a match further on is found.

  When CUBE refuses a query, cumin fetches again without the filters and applies them itself, and the walk then judged "last page" by the rows it had kept. A full page of a hundred that kept three, or none, looked like a short page, and everything after it went unread. The walk is now steered by what the server sent: its own word on whether more follows, else the number of rows received, and it moves on by that number, so a server that sends fewer rows than were asked for has none skipped. A page with no rows that says more follow ends the walk and says so in the result (`incomplete`), or fails it when nothing was gathered. `resources_getItems` answers the items of the collection it just fetched; it read the one before.

- bc7547c: An empty or relative XDG folder variable no longer puts caches and state beside the working folder.

  `@fnndsc/fond` exports `xdgDir_resolve(kind, env, home)`: the XDG variable for `config`, `state`, `cache` or `data` when it is set to an absolute path, else the folder under the home; cumin's caches and config, salsa's pipeline packages, stratus's records and scripts, brasa's runner and query records, chell's settings (on Linux; macOS and Windows keep their own folders), door file and history all use it. It also exports `home_expand` (`~` and `~/…` made the home folder), which stratus uses; porter makes a credential path absolute over it, so a `~name` path is no longer read as the home folder. Porter's state root and its berth layout are calypso's (`@fnndsc/calypso/berth` exports `porterStateRoot_resolve`, `porterSessionRuntime_path` and `berthFolder_pathIn`): an empty `PORTER_STATE_DIR` is unset and a trailing `/` is dropped, the same in porter and in calypso's berth scan; porter's `porterStateDir_resolve` is removed. The names one mise program hands another are `@fnndsc/menu`'s (`ATTACH_TOKEN_ENV`, `TERMINAL_ID_ENV`, `CONSOLE_ENV`, `HOST_CONTROL_ENV`, `DOOR_HOST_ENV`, `BERTH_ANCHORS_ENV`, `BERTH_OUTGOING_ENV`, `BERTH_IMAGE_ENV`); calypso and chell no longer export `ATTACH_TOKEN_ENV`, chell no longer exports `DOOR_HOST_ENV`, brasa no longer exports `URL_DOOR_ENV`, `BERTH_ANCHORS_ENV` or `BERTH_OUTGOING_ENV`. The stratus→porter deploy contract is menu's too (`PORTER_ENV_NAMES`, `BERTH_LAUNCHER_ENV_NAMES`, `PORTER_DEFAULT_PORT`, `BERTH_LAUNCHER_SECRET_FILE`, `BERTH_POLICY_FILE`), so a renamed variable does not compile on one side only; stratus no longer exports `PORTER_PORT` and porter's `PORTER_DEFAULT_PORT` is menu's. The daemon's settings a porter passes through to a session are calypso's list (`@fnndsc/calypso/settings`: `OPERATOR_SETTINGS_ENV`, with the elevation door's names), so a new setting is not stripped. `@fnndsc/menu` exports `bytes_format`, which the DICOM readout and the image bar share; brasa no longer exports its own. In ARGUS every pane finds its template's parts with one finder (`pane_find`), and the roster, a feed's facts and the files pane share one compact size form.

  Nothing is migrated. A setup that ran with an empty `PORTER_STATE_DIR`, or an empty or relative `XDG_CONFIG_HOME`, `XDG_STATE_HOME`, `XDG_CACHE_HOME` or `XDG_DATA_HOME`, kept its caches, records and porter state beside the working folder; it now reads and writes under the home (`~/.local/state/porter`, `~/.local/state/…`, `~/.cache/…`, `~/.config/…`) and finds none of what was left behind. Move those folders, or set the variables explicitly to absolute paths. A relative `PORTER_STATE_DIR` is still taken as given.

- 2a6b412: Both checkpoints are written by one throttled writer, and a pipeline is found by named ways in turn.

  How: `cache/checkpointWatch.ts` holds the identity-bound, throttled writer both checkpoints used to carry a copy of; finding a pipeline by what was typed tries its number, the id a slug names, a search by name, then a source file's name, each its own function, in the order it always did.

- 23f3fdf: Internal: logins, context moves, listings, uploads, PACS reads and checkpoint checks answer as before, in named steps.

  How a failed login is classified, how a context move writes who it names, a PACS query's decoding and a patient's series, the peer store's search and listing, the page walks, a job's log stream, the context read at start, a feed's shares, the tag index, a download's stream and an upload, a folder proved empty, a local tree stored, the resource walks and the proc checkpoint's checks each have their steps named on their own. The calls made, their order and every answer and refusal are unchanged.

- 15271c3: A long listing is walked by the server's own word on whether more follows, not guessed from a page's length.

  cumin read the next-page flag under a name the ChRIS client does not have, so the answer was always "unknown" and a walk could only guess from the length of a page. It now reads the client's own `hasNextPage`, which comes from the collection's `next` link, and the strict walk refuses a page that carries no links. In salsa's proofs an id beyond the range a number holds exactly, or text that is not plain digits, is no longer taken for an id.

- 4cac85a: Every record a session keeps is written by one writer, durably, and a kept VM's spec now lives in its state.json.

  `@fnndsc/fond` exports `recordFile_write` and `recordFile_writeAsync`: a fresh short temporary beside the record (`O_EXCL|O_NOFOLLOW`, never one already standing, removed on a failure only because this writer made it), the mode set exactly with `fchmod` unless the caller leaves it to the umask, the file synced, renamed over, and the folder synced; a folder sync that fails reports the commit as unconfirmed instead of throwing. The job runner's records, stratus's kept folders, chell's door tokens, cumin's checkpoints, salsa's pipeline packages, a berth's state and porter's identity files all use it, and `ownFile_write` is its checks over it. Each run of a job now writes its own log (`<source>/logs/<run>.log`, named by the record's new `log`): a restart opens its new log for appending before anything else (so a logs folder it cannot write refuses with the record and the old log untouched), saves its record, and a run picked up again after a daemon restart makes its logs folder again if it is gone; it and removes the previous run's log by that exact name only once the save is confirmed on disk, so a failed restart changes nothing and nothing is ever swept; a record written before keeps reading `<id>.log`; a record whose source or id is not its file's, or whose `log` names no run, is left alone with its files, and a log that cannot be read is said so and kept. A stratus cluster, network or VM keeps its spec inside `state.json` beside its state, so a declaration is one write and every writer of a record carries the spec forward; `cluster new` on a kept cluster, a VM found in the tenancy and a VM adopted from the vault each declare in one write (`ClusterStore.spec_declare`, `SpecStore.declare` with `at` and `record_change`). At daemon start (not when a backend is made) each kept folder's legacy `spec.yaml` is folded into its `state.json` once, by the folder's own name; a folder whose document names another, holds a different spec, or whose legacy file is not UTF-8 text is reported on the daemon's error stream and left as it was, a record the settle cannot read is refused and never quoted, a root that cannot be listed is reported and the other roots settle on, and a legacy file is removed only when the document read back holds its exact bytes. An explicit declaration whose write is confirmed retires the folder's legacy `spec.yaml` itself; a declaration adopted from the tenancy or the vault (`SpecStore.declare` with `adopted`) never removes it. A cumin roster or a salsa package store whose commit is unconfirmed removes no shard and stays due to be written again, and a removed cumin feed's shard goes only in a confirmed roster's sweep. A daemon older than this change reads a settled folder as having no spec.

- bf4506b: Close Round 3 audit findings across script resolution, alias invalidation, grant writes, seed status, and CLI exits.

  - **`@fnndsc/chell`**: `script_execute` canonicalizes the verified local script path with `realpathSync.native` so symlinked parent components followed by `..` prove and play the exact physical script file opened on disk.
  - **`@fnndsc/cumin` & `@fnndsc/brasa`**: `ListCache` exposes `stamp_isStale` and `resolvedPath_get` publicly, persists and restores optional `resolvedPath` targets across listing checkpoints, and evicts or dirties matching alias entries when `cache_invalidate`, `cache_invalidateTree`, `cache_markDirty`, or feed-roster invalidation touches the underlying store folder or feed.
  - **`@fnndsc/porter`**: `GrantStore.file_write` writes `door-grants.json` through `recordFile_writeAsync` so `0o600` permissions hold under restrictive umasks (`0o777`), and `HitLimit.hit_wait` shares the full-table admission check (`full_wait`) with `hit_take`.
  - **`@fnndsc/stratus`**: `seedJob_wait` and `seedResult_summarize` validate Kubernetes job `succeeded`/`failed` counts as nonnegative `int32` integers and honor terminal `Failed=True` job conditions before issuing a provisioning receipt.
  - **`@fnndsc/chili`**: `run`, `FileGroupHandler.files_share`, and `FileController.files_share` record a nonzero `process.exitCode` via `chiliExitCode_note` only on standalone CLI invocations outside `chili_capture`, so embedded `run_capture` callers never have their `process.exitCode` overwritten.

- c72bd18: Internal: code that nothing called is gone, and nothing anyone runs behaves differently.

  fond no longer exports `placed_isOwn`, which no package used. The rest was never reachable from outside its own package: cumin's job monitor and activity class, chell's old `chell.ts` barrel, salsa's second PACS result decoder, brasa's wildcard shim and the wildcard expanders only its tests called, stratus's per-command `*_run` wrappers (its tests now declare the command and run it the way the shell does), and options and hooks no caller set. A porter launcher start checks a cohort with one function, and a followed start still refuses a bad one with 400 before its stream begins.

- d6e49b7: A folder is not taken for empty on a listing that came back malformed, short, or with rows that say too little.

  Removing a folder asks first what holds its path and whether it holds anything, and a wrong "nothing" there deletes. cumin gains a strict walk of a collection, `resources_getWhole`, which follows the server's word on whether more follows and refuses a page that is not a list or carries no items; salsa's `files_listWhole` and the proofs in `files/proof` use it. A row with no name, or one of the name asked about with no usable id, now ends the proof with the reason. A folder or file whose own name ends in `.chrislink` is found under that name; only a link has the suffix read as CUBE's mark.

- Updated dependencies [8d93d31]
- Updated dependencies [80811d8]
- Updated dependencies [730da29]
- Updated dependencies [9ad35e1]
- Updated dependencies [ed2170f]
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
- Updated dependencies [cb3de69]
- Updated dependencies [139ec23]
- Updated dependencies [0771098]
- Updated dependencies [bc7547c]
- Updated dependencies [2691e29]
- Updated dependencies [23f3fdf]
- Updated dependencies [fe49411]
- Updated dependencies [569270b]
- Updated dependencies [26419a8]
- Updated dependencies [2f75ae6]
- Updated dependencies [346dc21]
- Updated dependencies [17ca76b]
- Updated dependencies [4cac85a]
- Updated dependencies [9b74e1e]
- Updated dependencies [51522c9]
- Updated dependencies [9232cf1]
- Updated dependencies [4f6862c]
- Updated dependencies [1a09210]
- Updated dependencies [c72bd18]
- Updated dependencies [4ea7c28]
- Updated dependencies [aa0f895]
  - @fnndsc/fond@0.7.0
  - @fnndsc/menu@0.42.0

## 3.30.6

### Patch Changes

- 0598ad2: A transfer pool moves files to or from CUBE several at a time, each failed file tried once more.

  `transferPool_run(items, work, { jobs, signal, retries, onSettled })` keeps at most `jobs` items in flight (1 to `TRANSFER_JOBS_MAX`, 32; `TRANSFER_JOBS_DEFAULT` is 8), tells each item as it settles, retries a failed one once, and answers what moved, what failed with its reason, and what a cancel left. A fired signal starts nothing new and reaches the work in flight. Each attempt runs in an error-stack scope of its own, so transfers side by side never drain each other's notes, and the last attempt's notes reach the caller's stack. Also at `@fnndsc/cumin/transfer-pool`, which loads nothing else of cumin.

- Updated dependencies [0598ad2]
  - @fnndsc/fond@0.6.2

## 3.30.5

### Patch Changes

- 839520f: A PACS file gets ten minutes to arrive, where the CUBE client's default of 30 s failed X-rays over about 9 MB.

  CUBE's client offers a PACS file only whole, with no stream. `pacsFile_getBlob` asks for it with `PACS_FILE_FETCH_MS` (ten minutes), which holds a 180 MB file on a CUBE that sends at 0.3 MB/s.

## 3.30.4

### Patch Changes

- e2806c4: A large upload to CUBE is no longer failed at 30 s. It fails only when it has made no progress for two minutes, and says how far it got. The file is posted over fetch, which reads it only as the connection takes its bytes, so a slow upload that keeps moving runs to its end; one that stops is abandoned with `CUBE stopped taking <name> after n of m bytes (nothing for 120 s)`, `CUBE took none of the m bytes of <name> for 120 s`, or `CUBE took all m bytes of <name> and did not answer for 120 s`.

## 3.30.3

### Patch Changes

- Updated dependencies [6223aeb]
- Updated dependencies [fe455c9]
  - @fnndsc/menu@0.41.0

## 3.30.2

### Patch Changes

- Updated dependencies [0f87832]
  - @fnndsc/menu@0.40.0

## 3.30.1

### Patch Changes

- Updated dependencies [8f565de]
  - @fnndsc/menu@0.39.0

## 3.30.0

### Minor Changes

- de5a6bf: A CUBE fills itself from the plugin index in git, with a plan and one question; descriptors are checked before upload.

  `plugin sync [source]` reads FNNDSC/chris-plugins (or another index: a GitHub repository at a ref, a directory or `.tar.gz` in CUBE, or a host path), compares it with the connected CUBE and shows the plan — add, add beside an older version, skip, and the reports (newer here, a different descriptor, an image under another version, here but not in the index, a descriptor that fails the checks) — then asks once and uploads four at a time; it never deletes or changes a plugin already there, `--plan` stops at the plan, `--ref` pins the index, and a non-administrator sees the plan and the `sudo` line. `plugin validate` checks descriptors without a CUBE: the index's schema, CUBE's upload rules, the file name, case clashes and every image on its registry (`--offline` skips the last and says so). `plugin index` shows or sets the index sync reads. `plugin add` takes `--json <file>`, and a plugin URL in another CUBE is passed to CUBE's upload; every refusal carries CUBE's own reason. `plugin add` now lives in salsa and brasa: chili's `plugins add` hands its words to salsa, and chili's docker helpers are gone.

### Patch Changes

- Updated dependencies [de5a6bf]
  - @fnndsc/menu@0.38.0

## 3.29.10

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

## 3.29.9

### Patch Changes

- Updated dependencies [352794c]
  - @fnndsc/menu@0.36.0

## 3.29.8

### Patch Changes

- Updated dependencies [2c02bd2]
- Updated dependencies [28a2e89]
- Updated dependencies [274ef4c]
  - @fnndsc/menu@0.35.0

## 3.29.7

### Patch Changes

- Updated dependencies [fa14453]
  - @fnndsc/menu@0.34.0

## 3.29.6

### Patch Changes

- Updated dependencies [ecc91e9]
  - @fnndsc/menu@0.33.0

## 3.29.5

### Patch Changes

- Updated dependencies [f6790b6]
  - @fnndsc/menu@0.32.0

## 3.29.4

### Patch Changes

- c742135: An identity that sees thousands of feeds can log in again: the boot no longer waits on CUBE's slow feed list (#1280). The token check reads `users/` instead of the API root, which is the feed list and took up to 22 s for `chris`; a CUBE that does not answer the check is said to be silent, never to have refused the token. Each client reads its root once for every caller, and feed-list pages wait 120 s instead of chrisapi's 30. A cold boot walks the feed index behind the listening daemon, as a restored one already did, so the session answers the door before its 120 s wait runs out; a `/proc` read that arrives first joins the walk instead of starting a second.

## 3.29.3

### Patch Changes

- Updated dependencies [41769da]
- Updated dependencies [0efbb7c]
- Updated dependencies [b8bc519]
  - @fnndsc/menu@0.31.0

## 3.29.2

### Patch Changes

- b53c0cf: A run started from inside a node's output now attaches to that node, not to a folder that merely looks like one (#1268). In `…/pl-dircopy_734517/data/subject_01`, a plugin or pipeline run used to start from instance 1, because the path reader took the deepest folder named `<anything>_<number>`. The node is now the last `<name>_<id>` of the chain right after `feed_N`, and nothing at or below a `data` folder counts. Plugins, pipelines and `proc here` all read it this way.

  A play whose starting folder cannot be given back at its end (removed during the play) now says so in one line instead of throwing over the play's own result.

## 3.29.1

### Patch Changes

- eba14cc: A folder you just removed no longer comes back in `ls`. CUBE accepts a folder's removal (202) and finishes it a moment later; until then its parent still lists the folder, and a listing read in that moment (the `ls` after `rm -r`, a pane's refresh) was kept as current, so the removed folder stood in `ls ~` for as long as the cache trusted that listing.

  `rm -r` and `rmdir` now return once CUBE has finished: they wait, 15 seconds at most, for the parent to stop naming the folder, and say so in words if it still does (`CUBE accepted the removal of … but still lists it after 15s`).

  The listing cache also no longer keeps a listing that a change overtook while it was being read. A read takes a stamp before it asks CUBE (`stamp_take()`), and `cache_set(path, data, { since })` does not keep a listing whose folder, a tree above it, or the whole cache was invalidated after that stamp. brasa's VFS takes the stamp for an `ls` and for the refresh behind a stale one.

## 3.29.0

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
  - @fnndsc/fond@0.6.0

## 3.28.6

### Patch Changes

- Updated dependencies [e1d052d]
- Updated dependencies [05ec948]
- Updated dependencies [46bc80d]
  - @fnndsc/menu@0.29.0

## 3.28.5

### Patch Changes

- ef93267: A /proc checkpoint shard that cannot be read or parsed costs its one feed, not the whole checkpoint. On pangea one shard on a failing disk sector (EIO) refused 738 good ones and the session booted cold; now that shard is named as torn (`feed 2291: unreadable (EIO)`), its feed walks again, and the rest restores (#1209).

## 3.28.4

### Patch Changes

- Updated dependencies [01fcb59]
- Updated dependencies [49ccdfd]
- Updated dependencies [49501d4]
- Updated dependencies [14f8fc1]
- Updated dependencies [dcdc6cd]
  - @fnndsc/fond@0.5.1
  - @fnndsc/menu@0.28.0

## 3.28.3

### Patch Changes

- Updated dependencies [1e637f1]
  - @fnndsc/fond@0.5.0

## 3.28.2

### Patch Changes

- Updated dependencies [21649d1]
  - @fnndsc/menu@0.27.0

## 3.28.1

### Patch Changes

- d6337c6: A folder made with mkdir -p is there at once for touch, ls and find, its new parents included.

  `mkdir -p a/b` makes `a` in the same CUBE step and says nothing of it, so a folder lookup kept as a miss for `a`, and the listings above it, still said it was absent: `touch a/x` answered "No such file or directory" and `find` saw nothing beneath. An invalidated folder now drops the misses kept for every folder above it, and `mkdir -p` forgets each listing above the new folder up to the first that already held its child. The smoke gains a `find` scenario: POSIX order and predicates on a scratch tree, and `/proc/jobs` judged whole from the index with no CUBE request.

## 3.28.0

### Minor Changes

- 20cd854: The job index keeps which pipeline run made each job, and find asks it with -pipeline and -workflow, CUBE never asked.

  Each `/proc/jobs` job keeps its CUBE row's `pipeline_name` and `workflow_id` (a job run directly keeps null), saved in the checkpoint. Jobs restored from an older checkpoint are read again once, feed by feed on six lanes, behind the prompt. `find /proc/jobs -pipeline 'FreeSurfer*'`, `-pipeline ''` (a direct run) and `-workflow ID` answer from the index; a job whose run is not known yet is not judged, and `find` names how many on stderr instead of dropping them silently.

## 3.27.20

### Patch Changes

- Updated dependencies [e9d9540]
  - @fnndsc/fond@0.4.0

## 3.27.19

### Patch Changes

- Updated dependencies [fb6813d]
  - @fnndsc/menu@0.26.0

## 3.27.18

### Patch Changes

- b1bffe1: A warm `ls`, `cd` or `cat` asks CUBE nothing. Whether a path is a folder comes from the memoised folder lookup, not a fresh listing of its parent; a lookup that found nothing is kept as long as a listing; /etc's compute.yaml and passwd and the /usr/share plugin records are kept. /proc/workflows, which walked every workflow on the CUBE, is unmounted (docs/proc.adoc).

## 3.27.17

### Patch Changes

- Updated dependencies [66f1956]
  - @fnndsc/menu@0.25.0

## 3.27.16

### Patch Changes

- d26f22c: Listing /proc/jobs and entering a feed no longer wait on CUBE: the roster check runs behind the answer after 250 ms. A session booted from a door's token keeps its folder lookups memoised, as a password boot always did; a lookup that finds no folder (a shared feed's own path) is kept 15 seconds instead of asked again by every caller; `ls` reads a listing once; a parent's fresh listing answers whether a child is a folder; the PACS server list is kept a minute. The terminal console's text is the transcript's size again.

## 3.27.15

### Patch Changes

- Updated dependencies [90b7688]
- Updated dependencies [554fd24]
- Updated dependencies [6bde343]
  - @fnndsc/menu@0.24.0

## 3.27.14

### Patch Changes

- Updated dependencies [c73c81b]
- Updated dependencies [1a2a0d0]
  - @fnndsc/menu@0.23.0

## 3.27.13

### Patch Changes

- 9065319: A feed shared with you is marked NEW until you open it, across logins (#1065). RUNS leads with a NEW SINCE YOUR LAST VISIT block, each row marked with who shared it, and the bar counts them. Opening a feed takes its mark off, and CLEAR NEW takes them all. `proc feeds --new` lists them and `proc seen` clears them. Your own feeds and public feeds are never marked.
- Updated dependencies [9065319]
  - @fnndsc/menu@0.22.2

## 3.27.12

### Patch Changes

- e29bf91: A feed shared to you is seen on your next look at the roster, not after the next ten-minute walk (#1058). The roster's delta reads each collection's newest page and walks whole when the total moved, so a share, an unshare or a deletion lands on the visit that follows it. `proc feeds <q>` matches a feed's title, its `feed_N` name and its id; a bare id the roster lacks is asked of CUBE live and adopted, or refused with why (not shared with you, or shared to a group you are not in). `ls /proc/jobs/feed_N` asks the same way. In ARGUS a RUNS filter that names a feed by id and matches nothing asks the session too: the row arrives marked, or the field says what CUBE answered. The roster frame gains REFRESH (`proc feeds --fresh`), and the bar says `CHECKING CUBE FOR THE FEED LIST…` while any walk runs and `FEED LIST CURRENT · n NEW` when it lands.
- 1b93202: A large file downloads, and a file in a feed shared with you downloads (#1061). A file stream has no 30 s deadline any more: CUBE held a 3.7 GB DICOM's first byte for up to a minute, and the old deadline killed every attempt. A watchdog fails a transfer only after two silent minutes, and says so. A file in a colleague's shared feed is read through CUBE's file browser, which serves it where `/userfiles/` answers 403. `download` names the kernel's reason (a stall, a refusal, a file too large to read whole) instead of "Failed to download file", and a file over 256 MB is never read whole into memory after a failed stream. ARGUS's DOWNLOAD streams through the daemon with its length in the header, so the browser draws its own progress and the daemon holds nothing whole.
- Updated dependencies [a0f0160]
  - @fnndsc/menu@0.22.1

## 3.27.11

### Patch Changes

- Updated dependencies [183aa7d]
- Updated dependencies [11853c6]
- Updated dependencies [ebd7b3e]
- Updated dependencies [27f3021]
- Updated dependencies [423971a]
- Updated dependencies [a12c6fc]
- Updated dependencies [6752575]
- Updated dependencies [e1215ef]
- Updated dependencies [1681476]
  - @fnndsc/menu@0.22.0
  - @fnndsc/fond@0.3.0

## 3.27.10

### Patch Changes

- Updated dependencies [8d15909]
  - @fnndsc/menu@0.21.0

## 3.27.9

### Patch Changes

- Updated dependencies [e1deb53]
- Updated dependencies [5bb17f6]
  - @fnndsc/fond@0.2.0
  - @fnndsc/menu@0.20.0

## 3.27.8

### Patch Changes

- 1a5c7ca: Nothing changes for chell, ARGUS or porter users: cumin takes Result and errorStack from the new @fnndsc/fond. It re-exports both, so every import still works, and the error stack stays one shared instance. The login probe export is renamed `url_probe` (was `urlProbe`) to follow the naming convention.
- Updated dependencies [803a423]
  - @fnndsc/fond@0.1.1

## 3.27.7

### Patch Changes

- df34da0: A failed login now says what failed, instead of always blaming the credentials. An untrusted TLS certificate names the host, the code and `NODE_EXTRA_CA_CERTS`; an unreachable CUBE says so with the code; only CUBE refusing the login mentions the password. The same holds for token logins, `sudo`, and porter's login page.

## 3.27.6

### Patch Changes

- d988570: A /proc checkpoint with one torn feed shard restores every other feed instead of being refused whole. A shard whose graph does not stand on its own (an instance naming a parent or join parent the shard does not hold, a twin, a stray, a cycle) is left out and named; its feed stays in the roster with no topology and is walked again. On titan one such shard, 475 of a feed's 477 instances, refused 210,010 instances and a restarted session booted cold.

## 3.27.5

### Patch Changes

- Updated dependencies [5a0eef5]
  - @fnndsc/menu@0.19.0

## 3.27.4

### Patch Changes

- Updated dependencies [73c0087]
  - @fnndsc/menu@0.18.0

## 3.27.3

### Patch Changes

- 1c7461b: An admin request CUBE refuses now says why. Admin POSTs are sent directly rather than through chrisapi's request helper, which replaced any non-Collection+JSON error body (Django REST field errors, Django's HTML error pages) with "Bad server response!". The refusal reads `CUBE refused POST <url> (HTTP <status>): <CUBE's own words>`, from field errors, a `detail`, a Collection+JSON error, or the text of an HTML page.

## 3.27.2

### Patch Changes

- 2d26368: Four defects the smoke suite's reds were hiding, fixed. `feed rm` now drops the feed from the session's index at once, so the RUNS roster stops listing a feed this session removed. The RUNS pane records the cwd on every promptline, so a pick is no longer replaced by a stale "move" minutes later. A follow superseded by a hand pick no longer takes the pane when its answer arrives late. RUNS pressed over a graph now leaves the graph whole (watch released, title and canvas cleared), and a feed listing brought by another command no longer pulls the roster over a graph.
- Updated dependencies [51315ec]
- Updated dependencies [33e4f1d]
- Updated dependencies [fe4b6b4]
  - @fnndsc/menu@0.17.0

## 3.27.1

### Patch Changes

- Updated dependencies [685ed59]
  - @fnndsc/menu@0.16.0

## 3.27.0

### Minor Changes

- 1c8b92d: A feed's name and sharing, whole, in the kernel (#853, slice 1). `/proc/jobs/feed_N/title` is writable: its first line renames the feed (`touch --withContents=`, `edit`), and the roster says so at once. `setfacl` speaks every entry CUBE has: `-m u:<user>:r`, `-m g:<group>:r`, `-m o::r` (public) and `-m o::-` (private again); `-x u:<user>` and `-x g:<group>` withdraw a grant (a feed that held none is said). `chmod o+r` / `o-r` is the other entry spelled as a mode. `getfacl` shows users, groups and `other::`. A feed is also named by `/proc/jobs/feed_N`. `feeds share` is retired and refuses by name; SHARE's question no longer says a grant is permanent; the access and tag verbs get a help category. cumin gains `feedAccess_read`, `feedShare_group`, `feedShare_revoke` and `feed_rename`.
- ddbd551: A feed's tags are kernel-covered (#831, slice 1a): cumin's `feedTags_list`, `feedTag_add` (the user's tag of that name, made if missing; idempotent) and `feedTag_remove` (the tagging goes, the tag stays); brasa speaks them as an extended attribute — `getfattr feed_12` dumps them, `setfattr -n tag -v urgent feed_12` hangs one, `setfattr -x tag -v urgent feed_12` takes it off, `setfattr -x tag feed_12` takes every tag off. A feed is named by id, feed_N, a /feeds/ path or /proc/jobs/feed_N; another attribute or flag is refused by name.
- 32e3919: `ls -l` shows a feed's tags (#831, slice 1c): a long listing that holds feeds (`feed_N` rows, as in `/proc/jobs` or `~/feeds`) prints each feed's tags as `#tags` after its title. The tags come from one map for the whole listing — the user's tags, then each tag's feeds — so a thousand feeds cost as many reads as the user has tags, never one per feed; the map is kept a minute and forgotten whenever a tag is added or removed here. A listing with no feed in it reads nothing.
- 59399fe: Tags are a vocabulary of folders under `/proc/tags` (#831, slice 4a). `ls /proc/tags` lists your tags (an unworn one too); `ls /proc/tags/<tag>` lists the feeds wearing it as links to `/proc/jobs/feed_N`, and `cd` through one lands in the feed. `mkdir /proc/tags/<name>` makes a tag, `rmdir` deletes one no feed wears ("Directory not empty" otherwise), and `mv` renames one. `setfattr -n tag -v <name>` no longer makes a tag: naming one that does not exist is an error naming the cure (`mkdir /proc/tags/<name>`). `rm` under `/proc/tags` is refused and names the verb that does the job. New builtin `rmdir` (empty folders only, as on Linux, on the store and in projections); `mkdir` and `mv` route a projection's paths to it, and a projection that makes or renames nothing refuses by name ("Read-only file system", "Invalid cross-device link"). The old read-only `/tags` projection is retired. cumin gains `tags_index`, `tag_create`, `tag_delete`, `tag_rename` over one cached index of the user's tags and their feeds.

### Patch Changes

- Updated dependencies [2826f2b]
- Updated dependencies [c1cf57e]
- Updated dependencies [51da853]
  - @fnndsc/menu@0.15.0

## 3.26.0

### Minor Changes

- 4864a34: `netstat`: the wire is a readout. The kernel keeps a ledger of every request it makes to CUBE (Node's diagnostics channels, nothing patched) — count since the session or the last reset, by endpoint family with time spent, the last few timed — and `netstat [-n <count>] [-r]` reads it as text and as the `net.stats` model.

### Patch Changes

- fbb1579: One folder lookup per path per session: `filebrowser/search?path=` is memoised through the listing cache (shared in flight, a miss never kept, dropped by the same invalidations the listings get), so a navigation no longer asks CUBE three times for the same path.
- 576b948: A group's members are read off its membership page: a membership row names its user (`user_id`, `user_username`), so `members_getAll` no longer fetches every member one by one — the boot's group warm asked CUBE for 51 users one by one on the dev CUBE and now asks for none; the linked user is fetched only for a row that does not name one. And the group items the one groups listing served are kept per client, so a group's members are read off its item instead of listing the group by id first (73 searches on a 73-group CUBE).
- 7fb4c21: A pipeline is resolved once per session: `pipeline_resolve` keeps its answer on the connection's client (by the specifier asked, the name and the id), the chrisapi item a search or a get served is kept beside it, and `pipeline_get` reads the pipings off that item instead of listing the pipeline again — a `pipeline diagram` costs at most three requests the first time (the id, the pipings, the defaults) and none the second; a /bin slug (`<base>_idN`) is resolved by its id outright instead of a name search that always missed and then the id as a fallback.
- Updated dependencies [4864a34]
  - @fnndsc/menu@0.14.0

## 3.25.0

### Minor Changes

- fbd3f0a: Data facts reader v2: a series in CUBE's PACS store is described by CUBE's own series record (asked once per patient) before any header is read, and each feed records `sourceFeed` when its data lies in another feed's output. Under DATA that lineage is drawn as a faint thread from the source feed's root (`joinFaint`: a thread, never a tube).

### Patch Changes

- Updated dependencies [fbd3f0a]
- Updated dependencies [fbd3f0a]
  - @fnndsc/menu@0.13.0

## 3.24.0

### Minor Changes

- e7f82dd: The /proc index can keep what each feed's data is (`ProcFeedDataFacts`: format, and for DICOM the modality and series description), persisted in the feed's checkpoint shard; a shard written before facts existed restores as before, and malformed facts are dropped without losing the feed's topology.
- 0f9ae74: The universe laid out once per identity: `proc layout <name>` answers where a surface last laid the universe out under a layout, and `proc layout put <name> <places>` keeps it beside the index checkpoint. ARGUS puts each settled layout and, in a browser that keeps none, draws from the session's copy at once, settling only feeds new since.

### Patch Changes

- Updated dependencies [d1da8ac]
- Updated dependencies [0f9ae74]
- Updated dependencies [d8e160c]
  - @fnndsc/menu@0.12.0

## 3.23.2

### Patch Changes

- 6b55e72: cumin: a finished sweep is saved whole. The checkpoint watcher dropped everything the cold sweep emitted (it was not yet current) and ignored the moment the cache became current, so a session whose sweep finished on a quiet CUBE wrote a few shards from later visits and never a roster, and its next boot was cold. Becoming current now writes the roster and every shard.

## 3.23.1

### Patch Changes

- 247bf09: cumin: a feed takes its shape from the instances the index holds, not from a walk down from its root. CUBE lists plugin instances newest first, so a cold sweep meets a feed's leaves long before its root, and the landing shape a surface draws — the UNIVERSE — stayed empty for the whole of a large feed until its oldest instance arrived. Per-feed roll kept on `instance_add`/`instance_remove`; `pluginChain_of`, `pluginGroups_of` and `instancesForFeed_count` read it; an instance whose parent has not landed stands as a root until it has.
- 50f8a4e: cumin: a job group carries `errored`, how many of its count ended in error.
- c82f514: cumin: a landed feed carries its title, so a surface can name the molecule it draws.
- Updated dependencies [dac2d96]
- Updated dependencies [50f8a4e]
- Updated dependencies [c82f514]
  - @fnndsc/menu@0.11.0

## 3.23.0

### Minor Changes

- 7bba167: The door hands a token: a session can be started by a front that already logged the operator in.

  Today a session is started by the operator, at a terminal, with a password: `chell user@url -p … --daemon`. A login front on a shared host — the porter, the display manager the browser surface needs — exchanges the password for a CUBE token itself and holds the token, never the password. This is the seam that lets it start a session with what it holds.

  - cumin `connection_connectWithToken({ user, url, token })`: proves the token against the server BEFORE writing anything, so a refusal leaves the saved context alone; never exits the process; the refusal travels in the outcome, not on the error stack.
  - brasa `sessionConnect_withToken(user, url, token)`: the headless connect beside `sessionConnect_fromSaved`, setting the context the way a credentialed boot does and leaving the working directory as it was.
  - chell `--auth-token-stdin`: the token comes in on stdin, one line, never on argv where `ps` shows it to the host. Refuses by name: without a `<user>@<url>`, beside `--password`, or with no line on the stream. The boot row reads `Connect  Connected to <url> (token)`.
  - chell `--daemon` off a TTY no longer spawns a console onto its pipe — a boot ends at a login only where there is a terminal to log in on; otherwise the daemon says so and keeps listening, as the standalone `calypso` binary already did.
  - menu `@fnndsc/menu/logo`: the mise brain and its frame renderer move from the kernel to the wire package, decoding with `atob` and touching no Node builtin, so a browser can draw the same brain a terminal boot does. brasa re-exports it; chell and calypso keep their import.

  Exemplar `14_tokenLogin` starts a daemon this way against a live CUBE, off a TTY, in isolated directories, and proves the Connect row and a live berth.

- 43b9440: The space of everything run here: the wait is drawn with what is known, and UNIVERSE is a face.

  While the job index warms, RUNS-02 had nothing to show but a refusal and a moving figure. Now the session reports each feed as the index reads it — its jobs collapsed by plugin per place in its pipeline (a fan of three hundred conversions is one node of 300), with a status on every node — on the prompt context (`procWarmup.landed`), and the pane draws them as they arrive: every feed its own small DAG, floating free like molecules in a solution, counts as weight and status as hue, feeds of one pipeline shape pulled together by an unseen anchor so the space settles into constellations. Every node is real. When the index is whole the roster takes over, as before.

  `proc universe` answers the same picture from the cache at any time, whole or warming, and says which; the dashboard's UNIVERSE tile opens it on the RUNS canvas. A feed's status words are now the DAG's own (`finishedWithError`, `started`, …) wherever cumin derives them from counts, so a feed on a surface wears the hue its jobs would.

### Patch Changes

- Updated dependencies [8a8dc25]
- Updated dependencies [1bdf876]
- Updated dependencies [5b520c7]
- Updated dependencies [7bba167]
- Updated dependencies [1c169d7]
- Updated dependencies [43b9440]
  - @fnndsc/menu@0.10.0

## 3.22.1

### Patch Changes

- Updated dependencies [9cf2ea2]
- Updated dependencies [d133ef6]
- Updated dependencies [c70e11e]
  - @fnndsc/menu@0.9.0

## 3.22.0

### Minor Changes

- aa923c6: A replayed PACS query no longer costs a round trip per series. Reconciling a stored answer against what CUBE already holds asked about every series in turn, two requests each, and held the whole answer back until the last one replied: a patient's history of 299 series took 20.6 seconds against a live CUBE, so a replay — whose entire purpose is not to trouble the wire — felt exactly like a fresh query. CUBE indexes a stored series by its study, so the reconciliation is now one page per study, with file counts fetched only for the series actually home. The same question costs 3.1 seconds. `seriesStorage_resolveMany` is the new bulk resolver; the per-series resolver stays for the paths that need it and for a study the answer cannot name.

## 3.21.1

### Patch Changes

- Updated dependencies [7c793ad]
- Updated dependencies [af2df66]
  - @fnndsc/menu@0.8.0

## 3.21.0

### Minor Changes

- 711e1b3: The boot's PACS-query row now reports the amount of queries the index holds, not the one record a resume re-touched. The sweep resumes from the newest query it already has with an inclusive `min_creation_date`, so CUBE hands that boundary record back and the loop counted it — a resume that found nothing new still read `Indexed 1 PACS query`. The sweep now counts only records the index did not already hold (new `QueryIndex.has`), carries the total held in its result, and the boot row reads `1905 PACS queries indexed`, adding `, N new` only when the top-up actually filed some.

### Patch Changes

- Updated dependencies [d89e31b]
  - @fnndsc/menu@0.7.0

## 3.20.0

### Minor Changes

- 49634f2: feat(cumin): CUBE pace — every paged list read is timed as it passes through `resource_call`, and `pace_get` reports the median of the last twenty

### Patch Changes

- Updated dependencies [49634f2]
- Updated dependencies [2545ffa]
  - @fnndsc/menu@0.6.0

## 3.19.0

### Minor Changes

- 6cd5ab1: feat(cumin): the feed-load register learns failure — `feedLoad_fail` names where a walk stopped, `feedLoad_of` reads one feed's load, and a failed entry is forgotten after a minute
- 57ba039: feat(cumin): `feedLoads_all` names every feed topology walk in flight, earliest first, with the failures still remembered; `feedTopology_evict` drops a feed's instances, roots and loaded mark while keeping its roster row
- adf8cc1: feat(cumin): `listPages_walkWindowed` — the one pagination loop, windowed: the first page alone to learn the total, then up to N pages in flight, each yielded as it lands; sequential when the server reports no total; a failing page ends the walk once the window settles
- 98ab832: feat(cumin): the process cache annunciates the roster walk in flight (`rosterSync_progress`/`rosterSync_get`, delta or full)

### Patch Changes

- Updated dependencies [6cd5ab1]
- Updated dependencies [57ba039]
- Updated dependencies [98ab832]
  - @fnndsc/menu@0.5.0

## 3.18.0

### Minor Changes

- f5c16fe: fix: a listing says what it could not read, and cat reports instead of crashing

  **A listing that could not read part of itself says so.** `ls` asks a folder for its directories, its files and its links, and a refused sub-listing was being dropped for looking like an empty one — so the home root whose file listing CUBE refuses rendered its folders alone, as though that were everything. The provider now names what it could not read (`Cannot fully list <path>: could not read files (Internal server error)`) and the listing carries that reason with the entries it did get.

  **`files_listAll`'s `null` meant three things** — an empty folder, a folder that is not there, and a folder the server would not describe — and nothing above it could behave correctly on one word that means all three. `files_listOutcome` says which: `listing`, `empty`, `missing`, `refused`. `files_listAll` stays as the lossy wrapper, but a refusal now throws rather than passing for absence.

  **A file is deleted by its id**, not by finding it in a listing first. The folder whose listing the server refuses is exactly the one an operator needs to clear, and a delete that walks the parent cannot help there. `chrisIO.file_deleteById` is the new door; other asset kinds still resolve through the group.

  **`cat` reports an unreadable path instead of ending the session.** A read that threw — a path that cannot be resolved, a server that refuses — escaped as an unhandled rejection that dumped an axios request object, auth header included, and killed the process. Each path is now resolved and read inside its own guard: the failure is reported like any other unreadable file, the rest of the line still runs, and nothing is dumped.

- ec3ef9f: fix: a listing shows what is there — no silent page limits

  `ls /net/pacs/queries` answered with 100 of 1,817 stored queries and said nothing about the other 1,717. That was one symptom of a pattern: callers reaching a single-page list call with a literal limit and returning the page as though it were the collection.

  **The default is now the collection.** A caller that names no limit gets a walk to exhaustion, not the first twenty. A caller that names one gets exactly that page, marked `incomplete` with what it is showing of what exists — a bound the surface can state rather than a truncation nobody sees.

  **A walk that stops says where.** CUBE fails some collection queries past an offset (measured: `userfiles` answers to offset 800 and returns 500 at 1000). The walk keeps what it gathered and reports where it stopped, rather than handing back a prefix that reads as an ending. A walk whose _first_ page fails is still a failure, since a listing that never started is not a short listing.

  **Three callers fixed:**

  - `pacs status` searched the first 200 queries for a matching expression, so anything older answered "not found". It walks now — verified live against a log of 1,897, finding query 3.
  - `getfacl` read a feed's first 100 grants. A hundredth name is not a natural place for that answer to stop.
  - A `ts` node's join edges are read from its parameters, which were fetched one page deep. A node with more parameters than a page silently lost its edges — a graph drawn short.

  **And a gate**, `npm run lint:listings`, in CI: a literal `limit` above one reaching a single-page list call fails the build unless the line says `listing-bound:` and why. Two bounds are declared today; both are exact-path lookups, not collections.

- 5a339f0: feat: a plugin is data — the manual becomes a projection of the model

  A plugin's substance existed only as text. `cat /bin/<entry>` fetched the plugin, formatted a manual, and that manual was the whole of what any surface could have — a paragraph nothing downstream can act on: not a card, not a parameter list, not a form, not an export.

  The kernel now builds the model first and renders the manual from it. `plugin info pl-dcm2niix-v2.0.0` answers with a `plugin.info` model carrying identity, the authoring facts, and every declared parameter; `cat /bin/pl-dcm2niix-v2.0.0` prints exactly the text it printed before, now as one projection of that model rather than a second independent scrape that can drift from it.

  **Parameters carry the flag as it is typed.** A plugin's own `flag` when it declares one, `--name` otherwise — a form built from the name alone would spell `--inputFile` where the plugin wants `-i`.

  **The parameter list is drained to exhaustion.** `getPluginParameters({ limit: 100 })` was one of the silent truncations catalogued in #401: a plugin declaring more lost the tail and said nothing about it. `pluginParameters_drain` walks to the end, and a live exemplar checks the model's count against the count CUBE itself reports — a client that both fetches and counts can agree with itself while being wrong.

  cumin gains `plugin_find` and `pluginParameters_drain` on the typed contract, so the `/bin` reader no longer reaches past it to the raw client.

  No surface change: this is the wire fact a plugin's one-node graph will read.

### Patch Changes

- 17964a9: fix: no write goes to a path the store already holds

  A write onto an occupied path leaves a row CUBE's own API cannot serve, and one such row makes **every** listing of that folder fail — the damage first seen as "the home root cannot list its files". It is reproducible in three commands, and all three ordinary write routes did it:

  - `mv a b` where `b` exists — its own PUT of `upload_path`.
  - `cp a b` where `b` exists — the copy uploads to an occupied name, and reported _success_ while doing it.
  - `upload a.txt` where `a.txt` exists — and this is the one that made the original rows. CUBE renames a colliding upload (`a.txt` → `a_VlIxMSp.txt`); mise then PUT the wanted path back onto the file, to undo a rename it read as spurious. That PUT is the damage.

  Each route now asks first, which costs one listing call and keeps the folder readable:

  - `mv` and `cp` refuse by name — `Destination exists: <path> — mise cannot overwrite a file; remove it first` — and a failed move or copy now reports the kernel's own reason instead of a bare `Failed to move` / `Failed to copy`.
  - `upload` renames back only when the wanted path is genuinely free, which is the case that rule was written for (a path deleted and not yet committed). Otherwise it keeps the name CUBE gave the file and says so: `'<path>' already exists — the upload landed as '<other>' rather than overwriting it`. A probe that cannot answer counts the path as taken, since the cost of guessing wrong is the operator's folder.

  The deliberate replace (`--csv-to --force`) is unaffected: it removes the file, waits for the path to stop resolving, then writes to a path that is free.

  `docs/CUBE-gaps.adoc` carries the reproduction, the mechanism and the client policy; upstream is ChRIS_ultron_backEnd#732.

- Updated dependencies [116e8ba]
- Updated dependencies [7181f7e]
- Updated dependencies [d2a4315]
- Updated dependencies [a245b5f]
- Updated dependencies [5a339f0]
- Updated dependencies [62761a3]
  - @fnndsc/menu@0.4.0

## 3.17.1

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

- Updated dependencies [e3948f1]
  - @fnndsc/menu@0.3.1

## 3.17.0

### Minor Changes

- 3afaa65: fix(cache): the listing cache's lifetimes stop lying, and the boot row says what it holds

  `ttl_get` compared exact paths or a doubly anchored wildcard, so `/home` never covered `/home/<user>/feeds` and `/feeds/*` matched a top-level path this VFS does not have. Two of the four tuned entries did nothing, and everything but `/bin` and `/PUBLIC` silently took the three-minute default. Matching is now longest-prefix on whole segments, so `/bindings` does not inherit `/bin`.

  Lifetimes are now split by whether a signal exists rather than guessed per path. Where `/proc` reports movement — `/home`, `/SHARED`, `/PUBLIC` — the clock is a backstop against a missed notification and runs long. Where nothing reports, it stays short. The plugin and pipeline indexes go to a day, because registration is an administrative act on a scale of months and an hourly re-walk was the most aggressive refresh in the table for the least mutable data in the system.

  The cache holds 500 path listings rather than 100, and says so the first time it fills: an evicted listing also leaves the checkpoint, so a session that quietly crossed the old cap came back thinner than the one that wrote it.

  The boot row `Listings` becomes `Folders` and reports age alongside count. It is the restored folder-listing checkpoint, not the plugin index, which has its own `Plugins` and `Pipelines` rows; and a count with no age says nothing about whether the restore was worth having.

  Also records the change-discovery entry in `docs/CUBE-gaps.adoc`: CUBE offers no way to ask what changed, which is why clients invent clocks at all.

- 5b4b7db: feat(cache): feed movement dirties the folder listings it touched

  `/proc` already learns when a feed arrives, vanishes, or finishes work. The folder-listing cache, in the same process, heard none of it and re-fetched on a clock instead. This is the wire between them.

  Two rules govern it. Your own act deletes and someone else's act dirties: a mutation removes the entry, because showing a file you just deleted is incoherent, while a job's output or a colleague's share is not wrong but merely behind, so the entry is marked and served at once while it refreshes behind. And movement coalesces, because a feed completing a fan-out stage lands many terminal transitions in the same second.

  Nothing subscribes to the process cache's change stream. That stream fires on every instance add and status observation, so indexing one large feed emits tens of thousands of events, none of which mean a file appeared. Movement is pushed from the three places that actually know: a job crossing into a terminal state, a feed arriving on the roster, and a feed vanishing from it. A merely-running job says nothing, having produced nothing to list.

  Feed-to-path mapping needs no new index. `path_extractFeedID` already reads a feed id out of any cached path, so a shared feed under `/SHARED` is reached by the same rule as one under a home folder, with no extra wiring.

  An arrival changes the folder a feed appears _in_ rather than anything inside it, and the roster speaks only in feed ids, so a host declares those folders once through `rosterParents_set`.

  An arrival is routed by how this identity sees the feed, so a public feed landing on a busy CUBE dirties the public root and not the identity's own feeds folder. A departure is not staleness at all: a feed this identity can no longer reach has no contents to serve, and a dirty entry is still served while it refreshes, so its cached listings are removed rather than marked.

- eaf6c67: feat(acl): a feed's access list, in the shell's own verbs

  An exemplar needed to share a feed and mise had no wrapper, so it reached past the stack to CUBE's REST. That is backwards: a missing wrapper is the work. A capability living in one caller's private REST call is invisible to every other surface and untested by the kernel's suite.

  The kernel gains `feed_share` and `feedShares_list`, over the client's own `addUserPermission` and `getUserPermissions` — which existed all along, so no raw REST was ever needed.

  Its shell face is `setfacl` and `getfacl`, not a `share` verb. Granting an identity access to a thing is an access control entry, and that is a verb a terminal already knows; "share X with Y" is a sentence, and reads as a natural-language assist rather than a shell:

  ```
  setfacl -m u:someone:r /home/me/feeds/feed_12
  getfacl /home/me/feeds/feed_12
    # file: home/me/feeds/feed_12
    user::rw-
    user:someone:r--
  ```

  A feed is named by id, by the `feed_N` a listing shows, or by any path holding one, so a path under `/SHARED` resolves by the same rule as one under a home folder. Group and other entries are refused rather than quietly read as users, an entry granting no read is refused because reading is what a CUBE share conveys, and `-x` is refused **by name** — CUBE models the grant but mise has no revocation to offer, and a shell that appears to strip an entry it cannot strip is worse than one that says so.

  The grammar sits in its own dependency-free module, as `cat`'s does: the engine graph cannot be loaded under jest, so a grammar inside the builtin is a grammar nothing tests.

- f8d1b1c: Index movement is annunciated: a feed's first-visit topology load (`feed 812 indexing: 3400/20000 17%`) and roster arrivals (`+feed 812`, feeds created since or newly shared) reach the prompt context's `procWarmup` segment — `feed`, `arrived`, and `sweeping` so a renderer can tell a sweep from a load — and the chell prompt renders both. The process cache keeps the two registers (`feedLoad_progress/clear/get`, `arrivals_note/recent`); the salsa feed walk and roster syncs feed them.

### Patch Changes

- f73e6c2: fix: a refused read says so, and the header stops wasting the space it takes

  **A file you may list is not always a file you may read.** CUBE lists the contents of a shared feed but refuses the bytes, answering 403 for a file whose size the same identity can see. mise reported that as "not found (404) or access denied (403)" — two opposite answers in one sentence — and the client returns null for a refusal as readily as for an absence, so no status reached the message at all. On the failure path only, the real status is now asked for and reported: a refusal names itself and says what it means.

  **argus swallowed it.** The viewer joined the rendered text of a failed read, which is empty, and drew a blank pane — indistinguishable from an empty file. A refused read now opens as `READ REFUSED` with the session's own words, and the row is remembered: it dims, strikes through, and carries a slashed-circle glyph explaining that it is listed but not readable. This is reactive by necessity, since a listing does not say what may be read.

  **The file browser's frame is not part of its scroll.** The caps and filter strip shared the scrolling box with the rows, so the scrollbar ran the full height of the pane, up behind the frame, and the sticky frame had to paint over whatever passed beneath it — which is what covered the first row's trailing cell. The frame now sits above a scrolling field, so the scrollbar begins at the frame's lower border.

  **The header used one column of two.** The version rows live inside a wrapper, so a two-column grid on the face made that wrapper the single grid item: ten rows stacked in the first track while the second sat empty. The grid moved onto the readout itself. Measured against a live daemon, the band falls from 246px to 199px (19% to 15.3% of viewport), both columns are used, no value wraps or elides, and the attribution is inside the fold instead of clipped.

  **Preview cards take the wheel**, on both axes, with scroll chaining contained, and hold 4000 bytes rather than 600 so there is something behind the gesture.

  **MEDICAL** replaces SICKBAY as the scheme's name and is the scheme a browser that has never chosen one starts in. A remembered `sickbay` choice maps forward rather than being lost.

- aa25502: The process cache records the compute resource each plugin instance ran on (from the CUBE list row), and the `feed.dag` model carries it per node (`mixed` for a group whose members ran on different resources), so a surface can hue a graph by where its work ran.
- 85c6813: The session-state context (working directory, feed, plugin, PACS server) is owned by the process once loaded: its files are written for the next process to restore from, never re-read mid-session. Two daemons of one identity shared a working directory through `cwd.txt`, and a `cd` in one moved the other. Identity (user, URL) still reads from storage; a connect reloads everything.
- Updated dependencies [5dc064e]
- Updated dependencies [73aa61a]
- Updated dependencies [4f034b9]
- Updated dependencies [aa25502]
- Updated dependencies [f8d1b1c]
  - @fnndsc/menu@0.3.0

## 3.16.1

### Patch Changes

- 25c4ebc: Faster daemon entry. A restored `/proc` roster now goes into service on a delta (feeds newer than the highest restored id) instead of a full feed-index walk; the full walk runs behind the listening daemon and reports how many feeds moved while it was away, each refreshing on its next visit (`procRoster_bootSync`; `procRoster_sync` now returns the feeds it brought in or found changed). The rendered `/etc/group` projection lives in the listing cache, so it survives a restart with the listings: past its freshness window it serves at once and re-renders behind itself, and a local membership change still forces a synchronous re-render. The listing checkpoint accepts any JSON payload, not only listings.

## 3.16.0

### Minor Changes

- 7a0f06e: The `/proc` checkpoint is now a directory of per-feed shards (`~/.cache/chell/proc/<identity-key>/roster.json` + `feed-<id>.json`) instead of one file. A mutation to one feed rewrites only that feed's shard, throttled to one write per 30 seconds per shard with the last change never dropped, so a growing 80k-node feed no longer drags the whole index back to disk on every change; a torn write can damage at most one feed, and a shard whose feed left the roster is ignored on restore. Execution metrics observed on a revisit are now checkpointed too (they previously never triggered a save). A legacy v2 single-file checkpoint is read once and migrated into shards; the old file is left in place for this release. Cache change events now say what they touched (`roster`, `feed`, `all`, `lifecycle`).
- c716624: Directory listings survive a restart. The listing cache is checkpointed (identity-keyed file under `~/.cache/chell/vfs/`, throttled writes) and restored at boot with each entry's original timestamp, so a restored listing is exactly as stale as it really is. Stale handling itself is fixed: the listing path used to serve any cached entry regardless of its TTL (a listing never refreshed until eviction or `ls -f`). Now a fresh entry serves as is; a stale one is served at once and revalidated behind itself when a host can carry the refresh (the daemon publishes the fresh `fs.listing` on the ambient bus, marked `fresh`), and is refetched in line at a plain console. `ls` models carry `fresh` per listing; `vfs.listing_get` exposes the listing with its freshness.

### Patch Changes

- 920e0ac: Checkpoint integrity: a snapshot whose topology-loaded feeds are missing from its roster is refused (never overwrite a good checkpoint with an amputated one), and an empty public-feeds walk while public feeds are already known is treated as a failed source — the known feeds are kept and a warning raised — instead of authoritative absence that removed every public feed from the roster.
- cece0dc: `/proc` freshness is now visit-driven. A revisit to `/proc/jobs/feed_N` (or a `feed diagram` re-render) is a delta, not a re-crawl: one feed-row fetch, and only when the job counters moved, a `min_end_date` walk of the nodes created or finished since the last visit plus an `active=true` sweep of the nodes still running. Nodes a dynamic pipeline spawns after the first load now appear on the next visit; previously they were invisible until `proc refresh`. Settled feeds are re-checked at most once per ten minutes, so work appended to a finished feed is still seen. A `/proc/jobs` visit (and `proc feeds` / `proc jobs list`) picks up feeds newer than the highest known id, and walks the whole index once the roster is older than ten minutes, so a feed shared later still appears.
- Updated dependencies [97af423]
  - @fnndsc/menu@0.2.0

## 3.15.1

### Patch Changes

- 44ba77a: Checkpoint schema v2: execution metrics reach existing caches.

  Metrics ride the warmup's list rows — but a v1 checkpoint restores the
  topology and settled feeds never re-page, so an existing cache would never
  backfill `startedAt`/`finishedAt`/`outputBytes`. The schema bump retires v1
  checkpoints: one fresh warmup repopulates with metrics, and the v2
  checkpoint carries them from then on.

## 3.15.0

### Minor Changes

- 1c195a7: Execution metrics ride the warmup for free: node differentiation lands.

  Every CUBE plugin-instance list row already carries `start_date`,
  `end_date`, and `size` — the same rows warmup and status refresh page
  through. They are now typed on the contract, captured into the proc cache
  (`ProcInstance.startedAt/finishedAt/outputBytes`, merged defined-only so a
  refresh never erases what warmup saw), persisted by the checkpoint, and
  projected by `feed diagram` onto each node's `metrics` (wall-clock
  `computeSeconds`, `dataBytes`). Zero new CUBE calls at any point.

  The molecule rendering scales by them (a SCALE pill flips between wall
  time and output bytes, re-projecting the remembered model locally), and
  timestamp-true pulse replay becomes possible.

- e58bf58: The wire contract moves out of `calypso` into a package of its own,
  `@fnndsc/menu`.

  A surface author should depend on the contract, not on the daemon that happens
  to serve it. Until now the contract was a subpath of `@fnndsc/calypso`, so a
  third-party surface took a dependency on the session host to learn the shape of
  a result. `menu` imports nothing from the stack and sits below `cumin`, so both
  the engine that produces envelopes and the browser that renders them can load
  it.

  Two vocabularies the contract narrows to moved with it, because they were
  declared above the thing that describes them: the structured-progress values
  (previously `@fnndsc/brasa/progress`) and the prompt-facing process-index state
  (previously `@fnndsc/cumin/proc-prompt`). Both are re-exported from their old
  homes, so existing importers are unaffected; `@fnndsc/cumin/proc-prompt` as a
  subpath is gone, and its types are available from `@fnndsc/cumin` directly.

  `CommandEnvelope` is now inferred from the schema that validates it. The engine
  and the wire previously carried separate declarations of the same shape, tied
  together by a compile-time assertion that one stayed assignable to the other; a
  single inferred type makes that drift impossible rather than detected.
  `@fnndsc/cumin` re-exports the name, so nothing that imports it changes.

  `@fnndsc/calypso/protocol` no longer exists as a subpath. Import
  `@fnndsc/menu`. The names remain re-exported from `@fnndsc/calypso` itself for
  now, since most of the stack has always reached them there.

  This is the scaffold for envelope Phase-2 — a typed result model for every
  command — recorded in `docs/menu.adoc`. `menu` itself is unpublished until that
  work lands, so thirty payload shapes can settle without forcing a release each
  time.

## 3.14.0

### Minor Changes

- 386b28c: Walker edge hardening from post-merge review. `ListPage` gains `fetchedCount` so a page whose malformed rows were dropped client-side still advances the walk by what the server served, closing a refetch/early-termination gap in `listPageFlexible_wrap`-backed drains; `pluginPipingsPage_get` exposes the piping list with its pagination signals and the manifest and diagram projections use it (the diagram's `limit: 1000` single-shot now drains fully). A shared `collectionPage_wrap` replaces five hand-copied collection-to-ListPage transcriptions. Salsa's pure PACS folder grammar moves to a dependency-free `pacsGrammar` module exposed as the `./pacs-grammar` subpath, so test mocks forward the real functions instead of maintaining copies.

## 3.13.0

### Minor Changes

- b20fa64: Pagination completion: `listPages_drain` joins `listPages_walk` for callers that need a whole collection, and `ListPage` gains an optional `hasMore` hint so a walk survives servers that cap the requested limit. Cumin's own remaining loops (groups, group members, current-user memberships) now ride the shared walker, the peer-store link follower gains a cycle guard and a reported page cap, and the single-shot `limit: 1000` reads in feed resolution, feed comments, workflow creation, and pipeline manifests now drain every page instead of silently truncating at a guess.

## 3.12.0

### Minor Changes

- b0b478b: PACS payload and path-grammar consolidation. Cumin gains `dicomPayload`, the one home for DICOM query-payload interpretation (tag unwrapping including the DICOM-JSON `{Value: [...]}` form, study and series array location, UID lookups), replacing four diverged private copies. Salsa's `pacsHelpers` becomes the single authority for the PACS folder grammar, adding `folderUID_get`, `queryLabel_extractFromFolder`, and `queryFolderName_build`; the query path a surface builds now always matches the name the listing shows, including the title fallback the old builder lacked. Brasa's `pacsUtils` and `query` builtins consume the shared helpers; `pacs_tagValueExtract` remains as a compatibility alias.
- bb4e06a: One pagination loop for the wire contract: `listPages_walk` joins `ListPage` in cumin's chrisapi contract, owning offset advancement, total latching, and termination for every paginated CUBE read. The six hand-rolled loops in salsa (five in the /proc VFS provider, one in job search) now consume it, so page-walk edge cases have a single tested home.

## 3.11.0

### Minor Changes

- 14f8ee8: Deletion works from any context. `rm` no longer depends on the session's
  current directory or a prior listing: `files_delete` anchors at the target's
  parent folder and loads its collection itself, and chili's `rm` passes that
  parent explicitly. New path-addressed deletion API: cumin
  `folder_deleteByPath` and salsa `folderByPath_delete`, which return only
  once the CUBE confirms the folder no longer resolves. Context writes are
  ordered after session-filename resolution, fixing a fresh session's first
  `cd` intermittently losing its value.

### Patch Changes

- 69b0617: Typed chell API, third tranche: `cp` and `mv` join the facade with their
  existing `fs.cp`/`fs.mv` models. Fixing what their first typed run
  surfaced: file rename was silently broken against current CUBEs (the PUT
  field drifted from `path` to `upload_path`); cumin now sends the current
  field and falls back for older servers.

## 3.10.0

### Minor Changes

- 5285bd5: Cast burndown to the adapter floor. The wire contract gains the pipelines
  surface (`pipeline_get` with piping items and plugin metadata handles,
  `pipelineSourceFilesPage_get`); salsa's pipeline modules, feed joins, and
  brasa/chili call sites migrate onto typed accessors and honest converters.
  The repository's `as unknown as` count is now 2, both inside the licensed
  adapter seam, and the CI ratchet holds it there. chell progress bars also
  draw on the renderer's configured stream instead of assuming stdout.
- 919648f: Typed chrisapi wire contract over the jobs and PACS surfaces. cumin gains
  `feedsPage_get`, `publicFeedsPage_get`, `pluginInstancesPage_get`,
  `pluginInstance_get` (typed detail handle with parameters, status, logs,
  delete), and `downloadToken_create`, with the wire row shapes (`FeedData`,
  `PluginInstanceData`, `InstanceParameterData`, `DownloadToken`) declared once.
  salsa's proc provider, job operations, and retrieve watcher now call the
  contract instead of casting the opaque client per call site.

## 3.9.0

### Minor Changes

- 22db63f: Make PACS pulls observable and recoverable. A new `pacs status <expression | path | queryId>` reports one line per series: a fill bar of files registered in CUBE against the PACS-reported instance count, the derived state, and the in-CUBE `/SERVICES` folder for every landed series; an expression reuses the caller's most recent matching query instead of minting a new record per check. `pull` is now idempotent: series already fully registered in CUBE are skipped before firing, so re-running the same pull fetches exactly the missing series. Retrieve firing gets three attempts with backoff and is bounded to four concurrent creations, replacing the all-at-once stampede that overloaded CUBE and silently lost retrieves. A series whose firing still fails is reported as `FAILED TO FIRE, will not arrive; re-run pull`, distinct from watch-side failures, which now point at `pacs status` since their transfers usually complete server-side anyway. Cumin's status report gains the per-series storage folder (`seriesStorage_resolve`). The failure modes and operator playbook are documented in docs/pacs-pull-recovery.adoc.
- 590a943: Converge the two PACS retrieve watchers onto one engine. pull's battle-tested LONK machinery (bounded, retried firing; stall/timeout/no-activity detection; storage confirmation; refire loop) moves into salsa as the presentation-free `retrieve/watch` module; the `pull` builtin becomes a thin consumer rendering engine events onto its sink, and the PACS VFS provider's `cp` drops its 5-second polling watcher for the same engine, gaining firing retry, LONK push, and the idempotency skip. The convergence surfaced and fixed two latent defects that had made PACS `cp` unusable on real paths: the source parser assumed paths without the `/queries/` segment and rejected every real listing path, and the file downloader only consulted the userfiles collection, so PACS files under `/SERVICES` read as "not found"; it now falls back to the PACS files collection. Supporting dedup: cumin gains `retry_untilValue` (the one bounded-backoff loop) and `seriesStorage_resolve` gains bounded re-probing, replacing the per-package storage-resolver copies; the `_qid:` parser is now shared from salsa.

### Patch Changes

- 66bc932: Add ChELL group membership commands and include current CUBE usernames in the
  live `/etc/group` projection.
- 8ec8a4b: Add explicit, command-scoped CUBE elevation with `sudo <command>`. The active surface collects an administrator identity and hidden password; a temporary CUBE client runs only the nested command, then the normal session is restored. Group membership and plugin registration now suggest a copyable `sudo` rerun after an authorization failure, and plugin registration no longer owns a separate interactive admin prompt.
- d0ac04f: Preserve failure causes and tighten cache contracts. Errors that were replaced by generic messages now carry their real cause: controller and handler creation failures name the underlying error instead of "no ChRIS context", `cat` shows the actual fetch failure, docker command failures surface stderr detail, context-set errors actually print, settings load/save failures are announced instead of silently using defaults or losing changes, unreadable berth and discovery files are named instead of reading as "no daemon", token-file read errors are distinguished from the logged-out state, and resource deletes report why they failed. Every remaining deliberate error absorption now carries a dated adjudication comment. Cache contracts: the PACS provider's decoded-query cache caches settled results only and is size-bounded; the object-context factory gains an eviction hook (`objContext_evict`) for deleted plugin or feed ids; `mv` and `cp` invalidate the whole affected listing subtree; and a new PACS query invalidates the cached `/net/pacs/queries` listing so it appears in the next `ls` immediately.
- 886f09c: Fix stale directory state in long-lived daemons. Folder object contexts are no longer cached in the cumin context factory: folder paths are not stable identities in CUBE (deleting and re-uploading a directory assigns a new folder id), so a group bound at first touch kept serving the dead folder for the life of the process, which in a calypso daemon meant a freshly uploaded directory listed as permanently empty and `ls -f` could not recover it. Plugin and feed contexts keep their stable-id cache. The listing cache gains `cache_invalidateTree`, and `rm` and directory uploads now invalidate the whole affected subtree, so a delete-and-re-upload cycle cannot serve still-fresh nested listings from the old tree. The salsa native provider also distinguishes a missing folder from an empty one: when every sub-listing comes back empty it probes the parent, and a nonexistent path reports "No such file or directory" instead of rendering as an empty directory.
- d0ac04f: BEHAVIOR CHANGE: failures no longer read as empty results. Commands that previously printed nothing and exited 0 when a fetch failed now report the error and exit non-zero, following the codebase's `Result<T>` pattern throughout. Affected surfaces: listing a PACS study or series that does not exist errors instead of showing an empty directory; `store list`/`store search` and `compute list` error when the store or CUBE is unreachable instead of showing no entries; plugin registration no longer defaults to the `host` compute resource when the compute fetch failed; `rm` on a feed fails when running jobs could not be cancelled instead of claiming success; a recursive scan that cannot list a subtree reports the exclusion instead of silently omitting it; batch job-status gaps and disconnected status fetches push visible warnings; the native VFS distinguishes "folder absent" from "could not verify" so probe failures no longer masquerade as missing directories; `cp` fails when path resolution fails rather than proceeding with a guessed path; join-edge resolution retries after a transient failure instead of permanently recording no joins; and the remote client reports invalid daemon messages instead of silently dropping them. Exit codes are now truthful end to end: `ls` reports an error status when any listing fails instead of aggregating failures into success, and `chell -c` derives its exit code from the command's envelopes, so a failed one-shot command exits non-zero even when the builtin did not set an exit code itself.
- 0e92d4d: Persist and reconcile daemon `/proc` checkpoints, fix wildcard listing of
  virtual executables, keep remote admin prompts on their originating surface,
  add a Unix-style `id` builtin for the current CUBE UID/GID projection and group
  memberships, and make versioned-plugin help, parameters, and README output
  compose correctly through terminals, pipes, and redirects.

## 3.8.4

### Patch Changes

- Carry per-node CPU, memory, GPU, and worker controls through the typed CUBE
  Workflow `nodes_info` contract.
- Accept typed plugin-run parameters without a lossy CLI string round trip.

## 3.8.3

### Patch Changes

- Preserve structured feed-creation parameters, including titles containing
  commas, while retaining support for legacy comma-delimited parameters.

## 3.8.2

### Patch Changes

- Carry cold, cached-refresh, and failed `/proc` lifecycle state through the
  CALYPSO prompt contract; reorder p10k segments and render distinct lifecycle
  clues for local and remote surfaces.

## 3.8.1

### Patch Changes

- 6f0833a: Release the coordinated ChELL stack with deterministic `/proc` topology progress, complete visible-feed indexing, safe warm-up query gating, remote one-shot command completion, and refreshed daemon documentation.

## 3.8.0

### Minor Changes

- e630f79: Draw registered CUBE pipelines with `pipeline diagram <id|name>` or the `/bin` shorthand `<pipeline> --diagram`. Bare output uses the same shallow tree machinery as feed diagrams, `--withargs` appends stored non-null plugin defaults, and `--signalflow` emits the same SignalFlow YAML dialect as feeds. `feed diagram <specifier>` is now a shallow alias of `feed tree`; feed graph commands accept IDs, `feed_N`, exact or unambiguous title searches, and infer the feed from the current `feed_N` directory when omitted.

## 3.7.0

### Minor Changes

- a1f6694: Feed-DAG data layer. Projects a feed's cached plugin-instance topology into a flat,
  surface-agnostic `FeedGraph` and resolves topological-join (`ts`) edges.

  - **cumin:** `ProcInstance` gains `pluginType` (authoritative `ts` detection) and
    `joinParentIDs` (cached join overlay); `ProcCache.joinParents_update`/`joinParents_get`
    and `feedInstanceIDs_get` (anchor-tree traversal).
  - **salsa:** `feedGraph_build` + `signature_compute` (a per-node topology signature — a
    hash of plugin name plus the sorted child signatures, status excluded — so surfaces can
    group isomorphic siblings without re-deriving the grouping); `feedJoins_ensure` /
    `nodeJoins_resolve` fetch a join node's `plugininstances` parameter and record its extra
    parents (sources minus the anchor).

## 3.6.0

### Minor Changes

- 0d358c5: /proc now caches settled job status. A finished plugin instance
  (`finishedSuccessfully`, `finishedWithError`, `cancelled`) never changes, so its
  status is kept permanently once observed. Consequences:

  - Listing a fully-finished feed under `/proc/jobs` is instant — no status calls.
  - Live status for active feeds is refreshed with a single feed-scoped list call
    (the list response already carries `status`) instead of one detail fetch per node.
  - Reading a settled instance's `status` returns the cached value without an API call.

## 3.5.0

### Minor Changes

- aa81b0a: Add the error stream to the envelope contract and convert the first fs builtins. `CommandEnvelope` gains `renderedErr` (printable stderr text, ANSI permitted), keeping the error stream separate from pipeable data; `envelope_error` accepts it as a third argument; the structured `errors` field is machine-facing and no longer presented by delivery. chell's `OutputSink` gains `err_write` (stdout sink routes to stderr; capture sink passes through uncaptured, matching today's pipe semantics). Builtins converted: `cd`, `mkdir`, `touch` (models `fs.cwd`, `fs.mkdir`, `fs.touch`), rendered and error-stream bytes identical to the previous behavior.
- 2099ff6: Make the error stack async-context aware and drain it per command. cumin's `errorStack` gains `scope_run` (run work against an isolated stack), `checkpoint_mark`, and `checkpoint_drain`: fire-and-forget background work (topology warm-up, background cache refresh) now runs inside its own scope so its error traffic cannot land in a concurrent foreground command's drain window. chell's dispatch checkpoints the stack before each command and drains anything pushed above the checkpoint into the envelope's `errors` field, escalating status to `error` when a genuine error was left on the stack — a reliable per-command failure signal that also retires the exit-code-delta status heuristic's blind spot (a later failing batch segment no longer reads `ok`). CLI behavior is byte-identical.
- c47ff22: Add the command result envelope (`CommandEnvelope`, `EnvelopeModel`, `ResolutionTrace`, `envelope_ok`, `envelope_error`, `envelope_isOk`): the typed container in which a command's outcome travels from execution to its host, carrying rendered terminal text alongside an optional kind-tagged model, drained error detail, and an optional intent-resolution trace. See docs/calypso.adoc for the governing design.

## 3.4.0

### Minor Changes

- The typed payload extractors (`listData_get`, `itemData_get`, `items_get`) and common chrisapi types (`PluginInstance`, `Feed`, `FileBrowserFolder`, ...) are re-exported from the package index. The `chrisConnection` singleton is now initialized in place instead of reassigned, fixing stale named-import bindings in ESM consumers.

## 3.3.0

### Minor Changes

- Route all chrisapi access through a single adapter seam (`src/chrisapi/adapter.ts`). The public API is unchanged; responses whose `data` payload is missing now surface as errors instead of propagating `undefined`. Enforced repo-wide by a new `lint:seam` CI check.
