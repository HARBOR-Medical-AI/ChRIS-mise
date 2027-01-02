# @fnndsc/salsa

## 4.8.0

### Minor Changes

- c07dc35: A feed with a cancelled job no longer reads as finished successfully, and says how many were cancelled and why. ChRIS cancels a job itself when it cannot start it, and a feed that lost some that way read `finishedSuccessfully`. It now reads `cancelled` in `proc feeds`, `feed tree`, `expect`, the runs list and the prompt's notes. `proc stat` and `feed tree` give the count and ChRIS's reason, a waited run names it, and in ARGUS the bar over an open feed and the facts of the job do the same.
- 974946f: An imaging study opens in about two seconds instead of twenty or more, because ChRIS is asked about it once. `pacs study` shows a study's series and the same patient's other studies; `--look` also counts each series' images. `pacs series` lists one series' images in scrolling order. A path that may pass through links is also found faster, since its folders are asked about together, and a path among the imaging series is not asked about at all.

  Reading ahead (the index of jobs, what each feed holds, older studies) now gives way while a study is being opened, and a feed read that runs out of time stops asking ChRIS instead of going on behind. `pacs studies`, `pacs study` and `pacs series` run beside other lines instead of taking turns with them, and an image of a series just listed is fetched without listing its folder again.

### Patch Changes

- Updated dependencies [c07dc35]
- Updated dependencies [94991ae]
- Updated dependencies [491e345]
- Updated dependencies [974946f]
  - @fnndsc/cumin@3.34.0

## 4.7.0

### Minor Changes

- 311ba50: The /proc index is built feed by feed and retries a failed feed by itself: one CUBE timeout no longer ends it.

  The index never reads CUBE's unfiltered plugin-instance list, which orders by an unindexed column and counts every row on every page: for an identity that sees a million jobs, each 100-row page sorted and counted the whole table. Each roster feed's jobs are read with its own `feed_id=` listing, three feeds at a time (`SWEEP_FEEDS_IN_FLIGHT`): feeds a session visited first, then feeds with running jobs, then the newest. Feeds the cache already holds (a restored checkpoint) are skipped, and the index is complete only when every roster feed is in it. A feed whose walk fails goes to the back of the queue; every walk pauses 5 s, doubling to at most 5 minutes while failures come in a row, and each feed that lands resets the pause. It retries while the session lives (`procTopologyRetryPolicy_set` can bound it). `procTopology_status` reports `retrying` with the try, the last error and the time of the next try; `procTopologyRetry_listen` hears each retry; `procTopology_retry` cuts a pause short; `proc refresh` and a change of identity end the pause and the run. `procTopologyPage_lastMs` gives the last instance page's time; feed walks wait `INSTANCE_PAGE_TIMEOUT_MS` (120 s) per page.

### Patch Changes

- Updated dependencies [19ed33f]
- Updated dependencies [311ba50]
  - @fnndsc/cumin@3.33.0

## 4.6.1

### Patch Changes

- 8cd9433: A shared feed whose folder CUBE refuses says Permission denied and who can fix it, never an empty pane. When a path under someone's `feeds/feed_<id>` lists as absent, the native mount asks CUBE for the feed and then for the folder the feed names; a 403 there is reported as `Permission denied: feed_<id> "<name>" is shared with you by <owner>, but CUBE refuses its folder (filebrowser <id>); <owner> can share it again`, in place of "No such file or directory" (CUBE's path search hides a refused folder as if nothing were there). cumin adds `HolderClient.feedFolder_refusal` and `feedShareRefusal_say`. ARGUS draws a place that would not list in the pane's field, ACCESS DENIED for a permission refusal and COULD NOT LIST otherwise, with the session's words whole and the row marked: inside a node's overlay the refusal used to land on a state line the overlay does not have, so opening a node's `data` link there did nothing visible.
- Updated dependencies [8cd9433]
  - @fnndsc/cumin@3.32.0

## 4.6.0

### Minor Changes

- 730da29: cp and mv put things where a shell would, and several sources go only into a folder proved to be one first.

  The mount alone chooses where a copy lands: `cp -r src dest` makes `dest` the copy when nothing is there, `dest/src` when `dest` is a folder, and when `dest/src` is a folder already its children merge into it create-only (a child held there is refused and said), never `dest/src/src`. brasa hands the destination over as written, with the name the source was written with before any link on it was followed (fond's `CpOptions.name`), so `cp -r mylink backup/` gives `backup/mylink` holding what the link points at, and `cp -r . dest` or `cp -r /home/ada/study/. dest` is named after the folder `.` stands for. That name is one component, which the mount checks: empty, `.`, `..`, a slash or a NUL is `EINVAL`, and the path it makes must sit directly inside the folder chosen. A PACS series copied into a folder lands at `results/Series_<uid>_<desc>`, one level down, as its help says. Since PACS always lays series out under the destination, it settles the destination before anything is retrieved: a folder there is copied into; nothing there, directly in a folder, is made create-only (a folder that turns up before it is made is `EEXIST`), so `cp -r …/Series_X results/` with `results` absent makes it as before; a file, a name two holders share, no folder above it or a proof that failed refuses with its errno and nothing retrieved. With `intoFolder` the folder must be there already. The destination is proved one folder again after each series is retrieved and before it is copied; one lost meanwhile ends the copy with what happened (`1 of 2 series retrieved, none copied; the rest not retrieved`) and retrieves nothing more, and so does one lost while a series is copied, proved again once that copy fails. A series CUBE already holds, copied to a folder inside the one it is registered in, is `EINVAL` before the destination is made or anything retrieved, the registered path resolved as the copy resolves it (`…/SE1/` is `…/SE1`); when that register cannot be read, the copy is refused whole with `EIO`, whatever the destination, nothing made or retrieved, saying why and to try again. A destination PACS made for the copy is left when no series went into it whole, and the failure says only what the copy did (`results was made for this copy, and this copy wrote nothing there`).

  `cp` and `mv` with several sources, with `-t` or `--target-directory`, and `mv` with a trailing slash, prove the destination one folder once, before anything is copied or moved: nothing there, a file or a link, a folder and a file sharing the name, or a proof that failed refuses the whole command, says the target and why, reports every source not done and exits 1. A mount that does not take entries into a folder (the tag projection) is refused up front the same way; a one-tag rename is asked of it as before. With the folder proved, each act is asked with fond's `CpOptions.intoFolder` (or `RenameOptions.intoFolder`), and the mount refuses anything but one folder there with nothing written (`ENOENT`, `ENOTDIR`, `EPERM`), so a destination replaced after the first proof is caught too. A provider says whether it honours this with `intoFolderOffered` (the native mount, the memory mount and PACS do), and the dispatcher answers `intoFolder_offered(path)`.

  The dispatcher checks every path a mount is about to write once the mount has settled it (`CpOptions.finalPath_check`, `RenameOptions.finalPath_check`): a path another mount owns, or one below a folder of mounts, is `EXDEV`, and a copy into what is copied, judged on resolved paths and through an alias, is `EINVAL` (PACS's own copy and a copy of the memory mount's `/` included). A copy within one mount is that mount's to make or refuse, a mount that copies out included; PACS refuses a destination in itself with `EXDEV` before anything is retrieved, and a copy out of it into any mount but the store is `EXDEV` as before. PACS's copy answers with the errno of its refusal (`ENOENT` for a folder required and not there, `ENOTDIR`, `EPERM`, `EXDEV` for another mount's), not `EIO`. The native mount asks it of a copy's final path and of every entry below it, PACS of each series folder and everything in it, the memory mount of each entry it copies, and a move of the place it derives before it moves anything, so a folder named `etc` copied into `/` with `/etc` mounted never writes a hidden `/etc`, and a mounted subtree below a copy is left as it was.

  A file copied into a folder (named as the destination, or with `-t`) is stored only once that folder is proved one again after its bytes are read, so a folder gone meanwhile is never made again by the upload; one gone after that, by the time the store proves the file's own path, is `ENOENT` the same (salsa's `file_store` takes `folderRequired`, and an `absent` proof says `folderAbsent` when the folder above it is proved absent too). A copy of a folder carries the first proof of its root through the read of its source: a root proved free where a folder turns up before the copy makes it (CUBE answers that one was there, or that one is there with its maker unknown) refuses the copy with nothing written, an empty source included; once the source is read and before anything is written, the folder the root goes into and what holds the root's name are proved again, each through its own parent, so a folder gone meanwhile is never made again by the copy's first folder, and a name taken, or a file turned up beside a folder to merge into, refuses the copy with nothing written; a folder proved there for a merge is copied into only if it still stands. A copy that falls short says so as its refusal, with the first refused entry's errno (`EEXIST` for a name held, `EXDEV` for another mount's): the first entry not copied and why, how many of how many, and how many below a refused folder were never tried; a refused child folder, a refused or cut-short listing, a folder that could not be proved, a name two holders share and a link each count, and the copy fails. The memory mount copies create-only too: a file never replaces a file or a folder, and a held child is refused with what is below it kept.

  A listing of a CUBE folder that could not be read is never an empty folder or a missing one. salsa's `files_listOutcome` answers `empty` only for a first page received whole, a list of items with none in it and no count of rows the server did not send (cumin's `ChRISResource.firstPage_isWhole`), and a walk with rows whose pages count more than the server sent is answered `incomplete`, as one cut short is; a walk that fetched no such page, or a folder lookup that failed, is `refused`. `ls` of a folder returns no rows only when its three listings were each read and empty; a refused listing beside rows read is said and the rows kept, and with no rows it fails with the reason. When no listing could be made, the folder is opened fresh, and one there is listed by its id, each of its three listings asked, a refused one said beside the rows the others gave (an error only when none gave any); only then is its parent asked, through the whole proof of the path, and only an absence proved there is "No such file or directory" ("Not a directory" for a file). Nothing in this answers from a cached listing or the memo of folder lookups. A folder of mounts whose store could not be read still lists its mounts, and the store's failure stays as the listing's diagnostic unless the store proves nothing is there; brasa shows a listing that said it could not read part of a folder with that reason, and no reader that keeps listings (`ls`, the refresh behind a stale listing, wildcard expansion, path completion) keeps it or announces it as whole, so the next `ls` reads it again; nor does any of them, `ls -d` and the leaf lookups through a parent included, keep a listing whose read began before a change to its folder (the cache's stamp is taken before every read). `ls` keeps the rows it read in its model and fails; `ls -d` says "No such file or directory" only under a parent read whole, and otherwise the path's own read's failure. A kept listing gone stale is no whole listing either: wildcard expansion and `ls -d`, and the leaf lookups `ls` makes through a parent, read the folder again rather than act on it. A wildcard over a folder not read whole, at any level of the pattern, or over a container that would not list (a folder, a mount, or a kind the backend's look holds others in, such as a stratus region), refuses the command before anything is acted on, with the read's reason; `berth anchor`, `berth close`, `gather add` and `grep -r` say such a folder instead of reading part of it as all of it; `gather add` takes a path's kind from its parent's row for it, and a parent whose read was refused outright, or threw, is no proof of absence either. `ls` of several folders keeps each one's header, a partial one's included, and one whose parent cannot be read (a folder is what lists as one; `/etc` and `/proc` refuse a listing of one of their files as `Not a directory`, so `ls /docs /etc/passwd` draws `passwd` with the files, and a job's `note` or `title` is named from its feed's row), says what a partial one could not read under its name, and carries that reason in its model as `unread`; argus's files pane marks such a listing PARTIAL on its state line, with the STALE warning's look, and says per path what could not be read. Completion keeps only what a whole listing listed (never the names it offers at `/`, which it offers whether the root's listing was kept or read, nor the plugins alone as `/bin`), and runs its reads on an error stack of its own, so a TAB leaves nothing for the next command to say. A target folder whose proof throws refuses `cp` and `mv` with several sources whole, saying why.

- ed2170f: A download writes only inside its destination, owner-only; a ChRIS name that would land elsewhere is refused. fond holds the places (`operatorFolder_place`, `operatorFile_place`, `placed_child`, a frozen `PlacedPath` token only fond can make, chained to the operator's root, held by identity and real path) and the one writer (`placedFile_write`: an owner-only temporary file made beside the place without following links, proved inside the root, renamed over the name; `placedFolder_make`). salsa now owns the local download (`download_one`, `download_many`, `deliveryRows_list`) and holds each listing row to the folder it was listed in (`files_listRecursiveChecked`); chili's download functions are thin wrappers over it, and brasa's `download` and berth's anchor call it without chili. Files are written 0600 (a berth anchor's 0400); a writable file in a read-only folder can no longer be replaced. On macOS a folder with an inheritable ACL allow entry refuses the download. `wireName_place` takes an ordinary colon as part of a name on POSIX and checks Windows names (devices, streams, trailing dots) on Windows. A new lint, `lint:host-writes`, lists every host write by call site.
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

- 616b812: A session no longer starts docker, or reads a key file or a checkout, on its host unless its operator granted that tier.

  How: a new surface capability, `engineProcesses`, is true for a person's own local shell and, for a daemon, only with the `shell` tier of host control; an attached surface cannot raise it. `plugin add` of an image gives salsa a docker runner only then, and salsa starts none on its own (`plugin_add`'s runner is optional; chili's own command line trusts docker for its process with `hostDocker_trust`). `--ssh-key-file` and `cluster adopt --from` are refused without the `files` tier before the path is touched. `scripts add` and `scripts pull` (git), `vm shell` (ssh-keygen and its session) and chili's `path scan --mermaid`/`--save` and `man doc --browser` need the `shell` tier too; a session without it still lists, opens and plays scripts already there. chili's command is now `dist/bin.js`: importing chili runs nothing. The refusals (`hostDisk_refusal`, `hostProcess_refusal`, `hostTasks_refusal`) now live in `@fnndsc/brasa`'s `core/hostGate`; `lint:hostgate` lists every engine source that imports `fs` or `child_process` with its reason.

- de44333: Passwords and tokens go only to the CUBE they were meant for, never to an address it points elsewhere. When stratus reads a ChRIS's accounts page by page with the admin's credentials, each next page is resolved against the page it was named on (a link with only a query keeps that page's path) and asked of the configured CUBE address with only the resulting path and query; a next page that would land on another host, or that names a page already read, is refused and the accounts are reported as not read; a blank next link ends the walk; and a redirect is not followed. Porter's login posts the password to CUBE's `auth-token/` without following a redirect (a 307 or 308 would have sent the password on): a redirect is reported as CUBE not answering. A login waits at most 15 seconds for CUBE, as the admin check does, and a login whose answer stalls or is unreadable after CUBE accepted it is reported as CUBE unavailable rather than as an internal error. Salsa's unused `pipeline_getContent`, which sent the token to any address it was given, is removed; read a pipeline's source with `pipeline_sourceGet`.
- 26419a8: A write whose content landed and was not seen to reach its name is now unconfirmed rather than failed.

  Its outcome is `EINPROGRESS`, which a caller can tell from a write that never happened. `dicomKey_describe` names what the DICOM dictionary says of a key, by keyword or by tag.

- 8e5aff5: Internal: stand-ins for a PACS answer are made on the answer as built rather than on the raw payload; `answer_standIn` is gone and `identifyingField_find` names the identifying field a key spells, however it is spelled. A birth date is withheld whole, and a date that is not one is withheld rather than passed on; `birthDate_convertToYear` is gone. A date must be a real calendar date to be shown (`date_isReal`).
- 4ea7c28: Internal: exports no package in the stack calls are removed; nothing anyone runs changes.

  - calypso: `nonce_isValid` (the daemon's own instance check, `INSTANCE_QUERY` in `instance.ts`, stays), `consoleCage_isActive`, `token_writeFile`.
  - chili: `colorConfig_get`, `files_downloadManyWithProgress`, `rate_format`, `chiliWriter_set`, `chiliWrite` and the writer's `write` member, `json_render`, and the plugin input-format detection (`PluginInputFormat`, `DetectedFormat`, `input_detectFormat`, `pluginNameAndVersion_extractFromImage`, `pluginName_extractFromImage`).
  - cumin: `ChRISPACSRetrieveGroup`, `identityScope_passed`, `feedShares_list`, `chrisVersion_get`, the package's own `main()`, `queryIndex_note`, `pipeline_forget`, `pipelineMemo_count`.
  - fond: `FinalPathCheck`. menu: `ListingItemKind` and `LISTING_ITEM_KINDS`. stratus: `STRATUS_SEGMENT_KEYS`.
  - salsa: `computeResources_list`, `computeResources_listAll`, `job_feedID_get`, `identifyingField_find`, `STOOD_IN_FIELDS`, `criteria_standIn`, `pipelines_listAll`, `dictionary_formatAsCLI`, `plugin_searchPeersByImage`, `storeImport_isSupported`, `feedStatus_refresh`, `files_copy`, `files_copyRecursively` (`path_copy` and the PACS copy's `files_copyTree` remain), and `procTopology_reconcileFeeds` with the scoped reconciliation only it started.
  - brasa: `builtinCommand_descriptionGet`, `pacs_tagValueExtract` (cumin's `tag_extractValue` is the one unwrapper), `path_resolvePure` and `PathContext`, `stackBanner_build` and `stackBanner_compose` (`stackBanner_rows` remains), `shellArguments_pathnameExpanded`.
  - chell: the unused `bootsequence_printIntroPanels`.

- 12fd337: After `connect` as someone else, a logout or a `sudo` command, nothing kept for the identity before is shown or reused. Where a link leads (salsa's path mapper, and which parents its walk could not read), a PACS query's decoded answer, a DICOM file's header and the pipeline package store (`/usr/share/packages`, and the diagrams drawn from it) are each emptied when who is connected changes, are neither read nor filled by `sudo` work or by work begun under an identity since replaced, and refuse a fill whose identity changed while it was out, whether or not the work was begun in a scope. The package store is kept per identity (`user@url`) instead of per CUBE, since CUBE shows a locked pipeline only to its owner: its key is who the connection is authenticated as (after a change of identity, the name that change was made with; before any, the saved login the connection was initialised with, while a usable token of its own is held), never the selected context, which outlives a logout and may name another user. An identity with no file of its own (a first run, or one whose store was kept under the CUBE alone, which is never read) is swept by the daemon's warm-up, a restored topology included, and until the registry has been read whole `/usr/share/packages` is listed as partial (shown, never cached), so it recovers without a manual command. A file with a row that cannot be read is shown for what it holds and swept again. A sweep is built apart from the store and published only when it read the registry whole, every listed manifest included: the store becomes exactly that pass (a pipeline no longer listed is dropped, and the kept listings of `/usr/share/packages` go when its pipelines change) and the file is written when it differs, a whole empty registry included; a pass that is not whole leaves the store as it was and writes nothing. A write that failed leaves no temporary file and is made again by the next sweep, and the warm-up's sweep runs beside the topology walk, never holding it. `pipelinePackages_restore()` now says whether the store is whole. cumin's connection gains `savedLogin_name()`, and its first client's CUBE is the one read with that saved login at startup; cumin gains `pipelineRegistry_read()`, which says whether the listing was whole; the listing cache's `cache_set` says whether it kept the listing, and brasa's `ListingCache.cache_set` now returns that boolean (a breaking change for a backend's cache). cumin's object-context factory no longer keeps plugin and feed groups: each is made with the client current for the work that asks, and `objContext_evict` is removed (a breaking change; nothing outside cumin called it). In brasa, a surface's file read, stream and write run as a piece of the session's work as a completion does; a listing revalidated behind a stale serve runs as work of its own begun under the session at launch, and repaints surfaces only when the cache kept it; a PACS server name is resolved from the server list each time rather than remembered; and the cohort folders known to be made are neither trusted nor marked by `sudo` work and are forgotten at a change of identity.

### Patch Changes

- 80811d8: A copy from one mount to another is now refused unless that pair is offered, instead of landing where nobody asked.

  The dispatcher handed a copy to the mount that owns the source with both paths, and that mount treated the destination as its own: a copy out of a scripts folder into a CUBE folder was written into the scripts folder's own disk, and a copy onto a `/proc` or `/etc` name was sent to CUBE as a file path. Now who owns each path is settled before either mount is asked anything, and again once the paths are resolved. Within one mount a copy is as it was. Across mounts it is made only out of a mount that declares `copiesOut` into CUBE's own tree, which is the PACS pull into a feed's folder; every other pair, and a folder that only holds mounts on either side, answers `EXDEV`.

- 1d13ae8: A save that fails part way no longer loses the file: the old content stays until the new content is seen in its place.

  Rewriting a file removed it and then created it again, two requests, and a failure of the second left nothing at the name. Now the new content is stored beside the old under a staging name, the old file is moved aside, the new one is moved onto the name, and only then is the old one deleted. Each step acts on a file by its id; after a move that reports an error the file is looked up before anything is undone, since the move may have happened; nothing is moved onto a path that is not proved free; and where it is not known which file is where, nothing is removed and the error names the paths. cumin gains `file_uploadReceipted`, which answers the stored file's id and path, and `file_locate`, which answers where a file is by its id. Whether a write is a first write or a rewrite is decided on proof of what holds the path: a folder listing that failed or was cut short stops the write, and so does a folder, a link or more than one holder at the name. A file is moved or deleted by its id only once it has been seen at the path it was put at, so one that another writer has since moved is left alone. And cumin's `file_moveById` tries the older rename field only after CUBE refused the newer one outright (HTTP 400), never after a reply that was lost.

- 5939023: Removing or moving a link acts on the link itself (`rm`, `rmdir`, `mv`), never on the folder it points at. Before, the dispatcher resolved the path once more, link and all, so `rm -r link` took the target's tree, `rmdir link` removed an empty target, and `mv link x` moved the target. Now the dispatcher's `rm`, `rmTree`, `rmdir` and a rename's source resolve only the folder an entry is in, and keep its last part as written (the root stays the root); `holder_prove(path, { entry: true })` proves the entry the same way, and without `entry` a link at the end is followed, as every destination proof still is (a folder reached through a link, or a link to a link, takes `mv a b l1`, `mv a l1/` and `cp --target-directory l1 a` as before). `rm -r link/`, with a trailing slash, removes the link only. `rm` resolves where each operand is kept at its own turn, after the removals before it, so `rm -r link link/child` removes the link and then finds nothing at `link/child`. CUBE refuses to move a link ("remove it and make it again"), and that refusal is what `mv link x` now says. An alias named directly is acted on as the fallback's own entry: the rule that refused it because it resolved into another mount is dropped, and a path below such an alias is still refused (`EXDEV`). `rm` and `rmdir` operands, and `mv` sources, whose last part is `.` or `..` are refused as written, before anything is resolved or asked (`rm -r link/.` would otherwise have acted on `link`); a destination so written (`mv file .`) is a folder, and still works. salsa clears its whole link-mapping cache whenever it asks CUBE to remove or move anything, so neither a removed link nor a name found to be no link is followed from a mapping still fresh, under any name. Files and folders whose names end in `.chrislink` keep their exact names and kinds through `mv` and `mkdir`, and the memory mount refuses a folder renamed into its own subtree before anything moves; both are now pinned by tests.
- 139ec23: An answer from CUBE is checked before it is used: a missing or mistyped field fails by name, not later. A field a caller reads without looking must be there and be the kind that is read. Until now the adapter handed an answer back as whatever type its caller named, and a missing id or a string where a number is read went on to fail somewhere else, or not at all. A failure says which field of what was wrong (`CUBE answered a feed whose id is missing, where a number is read`) and never prints the value. A list fails whole on its first bad row and names the row: no listing is returned short by rows it does not mention. Data that is absent is still an empty list; data that is there and is not a list is now an error and no longer an empty list.

  **Incompatible for callers of three exported functions.** `listData_get`, `itemData_get` and `items_get` each take a second argument, the shape, and take no type argument: `listData_get<Feed>(list)` becomes `listData_get(list, shape_build<Feed>('a feed')(['id', 'number'], ['name', 'string']))`, and `shape_object<T>('a thing')` asks only that each row be an object. `shape_build`, `shape_object`, `shape_nullable`, `ShapeError` and the `Shape` type are exported with them. The old one-argument form does not compile.

  In menu, `progressKindSchema` and `progressUnitSchema` are typed as what they yield: the enum or `undefined`. They already parsed an unknown value to `undefined`, while their type claimed the enum.

  Fields that CUBE may answer as null are typed so: the optional text and number fields of `PluginInstanceData`, `PluginData`, `ComputeResourceData`, `InstanceParameterData`, `PipelineRecord` and `PACSQueryRecord` are `string | null` or `number | null` where they were `string` or `number`, and each is held to its kind when it is there. A caller that passed one on as `string | undefined` now has to say what null becomes. `plugin info` no longer shows a null title, description, authors, documentation or category. `shape_build` takes only an object's type. A page whose `data` is there and is not a list, a served item with no data, and a list with a hole in it are each refused where they were read as empty or passed over.

  A plugin instance, listed or read by itself, is held to its id, its feed's id, its plugin's name and its parent's id; a row without them was handed on as a job with no number. A pipeline is held to what one is before it is kept for a later read. Creating a PACS query fails when CUBE gives no receipt with a numeric id, where it answered a query with no id. A feed note with only a title is read as before. `shape_build` and `shape_object` do not take a list's or a function's type.

- bc7547c: An empty or relative XDG folder variable no longer puts caches and state beside the working folder.

  `@fnndsc/fond` exports `xdgDir_resolve(kind, env, home)`: the XDG variable for `config`, `state`, `cache` or `data` when it is set to an absolute path, else the folder under the home; cumin's caches and config, salsa's pipeline packages, stratus's records and scripts, brasa's runner and query records, chell's settings (on Linux; macOS and Windows keep their own folders), door file and history all use it. It also exports `home_expand` (`~` and `~/…` made the home folder), which stratus uses; porter makes a credential path absolute over it, so a `~name` path is no longer read as the home folder. Porter's state root and its berth layout are calypso's (`@fnndsc/calypso/berth` exports `porterStateRoot_resolve`, `porterSessionRuntime_path` and `berthFolder_pathIn`): an empty `PORTER_STATE_DIR` is unset and a trailing `/` is dropped, the same in porter and in calypso's berth scan; porter's `porterStateDir_resolve` is removed. The names one mise program hands another are `@fnndsc/menu`'s (`ATTACH_TOKEN_ENV`, `TERMINAL_ID_ENV`, `CONSOLE_ENV`, `HOST_CONTROL_ENV`, `DOOR_HOST_ENV`, `BERTH_ANCHORS_ENV`, `BERTH_OUTGOING_ENV`, `BERTH_IMAGE_ENV`); calypso and chell no longer export `ATTACH_TOKEN_ENV`, chell no longer exports `DOOR_HOST_ENV`, brasa no longer exports `URL_DOOR_ENV`, `BERTH_ANCHORS_ENV` or `BERTH_OUTGOING_ENV`. The stratus→porter deploy contract is menu's too (`PORTER_ENV_NAMES`, `BERTH_LAUNCHER_ENV_NAMES`, `PORTER_DEFAULT_PORT`, `BERTH_LAUNCHER_SECRET_FILE`, `BERTH_POLICY_FILE`), so a renamed variable does not compile on one side only; stratus no longer exports `PORTER_PORT` and porter's `PORTER_DEFAULT_PORT` is menu's. The daemon's settings a porter passes through to a session are calypso's list (`@fnndsc/calypso/settings`: `OPERATOR_SETTINGS_ENV`, with the elevation door's names), so a new setting is not stripped. `@fnndsc/menu` exports `bytes_format`, which the DICOM readout and the image bar share; brasa no longer exports its own. In ARGUS every pane finds its template's parts with one finder (`pane_find`), and the roster, a feed's facts and the files pane share one compact size form.

  Nothing is migrated. A setup that ran with an empty `PORTER_STATE_DIR`, or an empty or relative `XDG_CONFIG_HOME`, `XDG_STATE_HOME`, `XDG_CACHE_HOME` or `XDG_DATA_HOME`, kept its caches, records and porter state beside the working folder; it now reads and writes under the home (`~/.local/state/porter`, `~/.local/state/…`, `~/.cache/…`, `~/.config/…`) and finds none of what was left behind. Move those folders, or set the variables explicitly to absolute paths. A relative `PORTER_STATE_DIR` is still taken as given.

- 8c9b531: Internal: every test file a package holds is one its jest runs, and a suite with no tests fails.

  brasa's suite no longer passes when it finds no tests (`--passWithNoTests` is gone). salsa's four files under `test/`, which no jest root reached, are retired: two no longer compiled against the code (`files_move` left `files/index`, and cumin's mock lacks `identityChange_listen`), and every case of the two that still passed is held by a suite under `tests/` (`feedsIntents`, `salsaMisc`, `storeImport`). calypso's browser test is retired: it was skipped in CI, and the variable that would have forced it was set nowhere; a real browser attaching to a real daemon is what the nightly ARGUS smoke does every night. argus's smoke says by name each scenario it was asked for and `SMOKE_SKIP` left out, so the nightly's ledger records the skip. Each package's coverage thresholds are now read from `scripts/ratchet-baseline.json`, where a change may raise them and never lower them.

- 15271c3: A long listing is walked by the server's own word on whether more follows, not guessed from a page's length.

  cumin read the next-page flag under a name the ChRIS client does not have, so the answer was always "unknown" and a walk could only guess from the length of a page. It now reads the client's own `hasNextPage`, which comes from the collection's `next` link, and the strict walk refuses a page that carries no links. In salsa's proofs an id beyond the range a number holds exactly, or text that is not plain digits, is no longer taken for an id.

- 4cac85a: Every record a session keeps is written by one writer, durably, and a kept VM's spec now lives in its state.json.

  `@fnndsc/fond` exports `recordFile_write` and `recordFile_writeAsync`: a fresh short temporary beside the record (`O_EXCL|O_NOFOLLOW`, never one already standing, removed on a failure only because this writer made it), the mode set exactly with `fchmod` unless the caller leaves it to the umask, the file synced, renamed over, and the folder synced; a folder sync that fails reports the commit as unconfirmed instead of throwing. The job runner's records, stratus's kept folders, chell's door tokens, cumin's checkpoints, salsa's pipeline packages, a berth's state and porter's identity files all use it, and `ownFile_write` is its checks over it. Each run of a job now writes its own log (`<source>/logs/<run>.log`, named by the record's new `log`): a restart opens its new log for appending before anything else (so a logs folder it cannot write refuses with the record and the old log untouched), saves its record, and a run picked up again after a daemon restart makes its logs folder again if it is gone; it and removes the previous run's log by that exact name only once the save is confirmed on disk, so a failed restart changes nothing and nothing is ever swept; a record written before keeps reading `<id>.log`; a record whose source or id is not its file's, or whose `log` names no run, is left alone with its files, and a log that cannot be read is said so and kept. A stratus cluster, network or VM keeps its spec inside `state.json` beside its state, so a declaration is one write and every writer of a record carries the spec forward; `cluster new` on a kept cluster, a VM found in the tenancy and a VM adopted from the vault each declare in one write (`ClusterStore.spec_declare`, `SpecStore.declare` with `at` and `record_change`). At daemon start (not when a backend is made) each kept folder's legacy `spec.yaml` is folded into its `state.json` once, by the folder's own name; a folder whose document names another, holds a different spec, or whose legacy file is not UTF-8 text is reported on the daemon's error stream and left as it was, a record the settle cannot read is refused and never quoted, a root that cannot be listed is reported and the other roots settle on, and a legacy file is removed only when the document read back holds its exact bytes. An explicit declaration whose write is confirmed retires the folder's legacy `spec.yaml` itself; a declaration adopted from the tenancy or the vault (`SpecStore.declare` with `adopted`) never removes it. A cumin roster or a salsa package store whose commit is unconfirmed removes no shard and stays due to be written again, and a removed cumin feed's shard goes only in a confirmed roster's sweep. A daemon older than this change reads a settled folder as having no spec.

- db918d9: A folder is removed only when proved empty: one whose files could not be read is no longer deleted with them.

  A listing keeps the rows it has when part of it fails, which is right for showing a folder. `rmdir` took those rows as the whole answer, so a folder whose files CUBE refused to list, while its subfolders and links read as empty, was deleted with everything in it. Now every listing of the folder must answer in full and hold nothing, and the parent's listings must show that a folder, and only a folder, holds the path; a listing refused, cut short at its bound, or not made at all ends the removal with the reason. The proofs are `pathHolders_prove` and `folderEmptiness_prove`.

- 2a6b412: The reading of `/proc` is split by what it owns, and the tree reads exactly as before.

  How: the `/proc` provider keeps the VFS verbs; the bookkeeping, the CUBE row models, one feed's topology, the catch-up queue, the feed index, the roster, the topology sweep, the pipeline backfill and locating a job each have a module under `vfs/providers/proc/`, layered so none imports another in a circle. The LONK watch of a retrieve is a class of its own, a pipeline invocation is prepared in named steps, and the admin token a plugin registration is made with is fetched in one place.

- 23f3fdf: Internal: feed data, copies, links, retrieves, DICOM slices, plugin checks and /proc answer as before, in named steps.

  A feed's data facts, a proof's rows, a copy's target, a new folder, a link's resolution, a retrieve's progress and confirmation, a DICOM slice's gray levels and a series' summary, a plugin's image and upload rules, its sync plan and its adding, a pipeline parameter's value, the PACS folders and files, and /proc's paths, subtree, files, sweep and roster visits each have their steps named on their own. The calls made, their order and every answer and refusal are unchanged; the retrieve's task records live in a module of their own and are still reached through the watch.

- 9232cf1: Close final security boundary findings across porter, fond, salsa, brasa, and chell.

  - **`@fnndsc/porter`**: `ProcessHost.boot_run` attaches an `'error'` listener to the spawned child and escalates timed-out boots from `SIGTERM` to `SIGKILL` after the stop wait; `GET /auth/device/:code` enforces the per-client `deviceHits` rate limit alongside `POST /auth/device`.
  - **`@fnndsc/fond`**: `privateTemp_write` sets mode `0o600` explicitly after creation so restrictive process umasks cannot leave the temporary file un-writable, and `ownFile_read`/`ownFile_write` refuse owner-executable (`0o700`) regular record files.
  - **`@fnndsc/salsa`**: `files_listRecursiveChecked` records folders whose file or directory group fails or returns an incomplete walk in `refused`, and `files_path_isDirectory` checks parent directories with `files_listWhole` instead of treating failed or truncated listings as non-directories.
  - **`@fnndsc/brasa` & `@fnndsc/chell`**: `folderListing_keep` checks invalidations on the resolved store path as well as the logical alias path before caching a listing, `script_execute` proves its local script path (`hostFile_prove` / `hostFiles_take`) so `chell -f` reads the local script even when disconnected, and `upload` includes both `targetPath` and `actualTargetPath` in its envelope model receipt.

- 90eab39: Sharing a file by its id now says that it cannot, instead of printing a line and reporting success with nothing shared.

  salsa's `files_share` never shared anything: it printed "Sharing file ..." and answered true. It now answers false, leaves the reason on the error stack, and prints nothing; chili's file controller reports that reason. Permissions are set with `setfacl`.

- f8b18cc: Administrator and login tokens go only to the CUBE you connected to, never to where it redirects.

  Administrative requests (local accounts, plugin registration) went to whatever administrative address CUBE's root advertised and followed any redirect, so a hostile CUBE, or anything able to redirect, could collect the administrator's token. They now go to the advertised address only when it shares the API root's origin, refuse it otherwise before anything is sent, follow no redirect, and treat a redirect as a refusal. `plugin_registerWithAdmin` now posts through the same administrative upload. Reading a file shared with you (through CUBE's file browser) now sends your token only to CUBE's own origin: a file address CUBE names elsewhere is refused before anything is sent, and neither the listing nor the download follows a redirect. Porter's read of who a token is (berth sessions) likewise follows no redirect (#1562).

  These requests now go through one guarded request: logins (user and administrator), the token check, discovery of the administrative address, administrative requests, uploads, file lookups, and the bytes of your own, PACS and pipeline files. Other chrisapi calls (folder moves and deletions among them) still go through the chrisapi SDK and are not covered. Each guarded request is held to the origin of the API root the client was made with (no address with a username or password in it), follows no redirect, and releases the body of anything it refuses. It picks a proxy per address exactly as chrisapi's axios does (`HTTPS_PROXY` for https, `HTTP_PROXY` for http, `NO_PROXY` matched the same way, by `proxy-from-env`); cumin now depends on `undici` and `proxy-from-env` for this. A file whose download address is blank is refused rather than read from the API root, and a file's size is still reported when its download address is refused. A download no longer has a whole-transfer deadline: it fails only when CUBE falls silent, which now also ends the request, and destroying a download stream mid-read abandons the request.

  How long CUBE has to begin answering: 30 seconds for most guarded requests; up to 120 seconds to discover the administrative address, so an administrative command against a CUBE that does not answer waits that long before saying it lacks administrator access; 30 seconds in all for the token check; 10 minutes for a PACS file; and no limit for a download stream (`file_downloadStream`) or an upload, which are watched for stalls instead. When your own copy of a file is refused (403) and the file browser's is refused too, the 403's reason is the one you see.

  A file is looked up by id at CUBE's own routes under the configured API root (`userfiles/<id>/`, `pacs/files/<id>/`, and `pipelines/sourcefiles/search/?fname_exact=…`), not at whichever collection CUBE's root advertises. The login address is resolved below the API root, so a root given without a trailing slash cannot name another host; a query or fragment on the root is dropped. An administrative address, cached or advertised, is checked against the API root before any administrative command proceeds, and a blank or foreign one counts as no administrator access. A refused login says only its HTTP status, never what CUBE answered; a token check answered with a redirect is reported with the redirect's status.

  API changes in cumin: `ChrisIO.file_upload` (with its rename-on-collision, which used addresses CUBE advertised) and the unused `dummy_upload` are removed; use `file_uploadReceipted`. `authToken_get` (which takes the API root as an optional fourth argument), `apiRoot_parse`, `files_list` and `fileById_read` are exported; `FileBytesSource.getFileBlob` now resolves to an `ArrayBuffer` and `getFileStream` to `{ data, headers }`. Salsa's administrator login uses `authToken_get` and follows no redirect, and salsa reads the API root with `apiRoot_parse`.

- 1a09210: A session reads or writes its host's disk only when started with the files tier of host control. Under a daemon without `--host-control=files`, these are refused by name where they used to act on the daemon's disk: `>` and `>>` (refused before the command runs), `play` of a manifest that is not one of the session's own files, `touch --withContentsFromFile`, `plugin sync`, `plugin validate` and `plugin add --json` on a host path, chili's `path upload`, `path download`, `chefs upload` and `files create --from-file`, and stratus's `--admin-password-file` and `--password-file`. A local shell is unchanged: its disk is its operator's. `play` now tells three things apart: a manifest that is not there, one the session's files refused or could not serve (said as that, with the disk not looked at behind it), and one beside the engine that the tier does not allow. In stratus, a script in the library (`/scripts/...`) plays with no tier; a path in a checkout on the daemon's host needs it.
- c72bd18: Internal: code that nothing called is gone, and nothing anyone runs behaves differently.

  fond no longer exports `placed_isOwn`, which no package used. The rest was never reachable from outside its own package: cumin's job monitor and activity class, chell's old `chell.ts` barrel, salsa's second PACS result decoder, brasa's wildcard shim and the wildcard expanders only its tests called, stratus's per-command `*_run` wrappers (its tests now declare the command and run it the way the shell does), and options and hooks no caller set. A porter launcher start checks a cohort with one function, and a followed start still refuses a bad one with 400 before its stream begins.

- d6e49b7: A folder is not taken for empty on a listing that came back malformed, short, or with rows that say too little.

  Removing a folder asks first what holds its path and whether it holds anything, and a wrong "nothing" there deletes. cumin gains a strict walk of a collection, `resources_getWhole`, which follows the server's word on whether more follows and refuses a page that is not a list or carries no items; salsa's `files_listWhole` and the proofs in `files/proof` use it. A row with no name, or one of the name asked about with no usable id, now ends the proof with the reason. A folder or file whose own name ends in `.chrislink` is found under that name; only a link has the suffix read as CUBE's mark.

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
- Updated dependencies [59ddcbd]
- Updated dependencies [10f9359]
- Updated dependencies [93ad44c]
- Updated dependencies [139ec23]
- Updated dependencies [0771098]
- Updated dependencies [bc7547c]
- Updated dependencies [2a6b412]
- Updated dependencies [23f3fdf]
- Updated dependencies [23f3fdf]
- Updated dependencies [15271c3]
- Updated dependencies [346dc21]
- Updated dependencies [4cac85a]
- Updated dependencies [bf4506b]
- Updated dependencies [9232cf1]
- Updated dependencies [f8b18cc]
- Updated dependencies [1a09210]
- Updated dependencies [c72bd18]
- Updated dependencies [4ea7c28]
- Updated dependencies [12fd337]
- Updated dependencies [0e565a4]
- Updated dependencies [d6e49b7]
  - @fnndsc/fond@0.7.0
  - @fnndsc/cumin@3.31.0

## 4.5.7

### Patch Changes

- 068ca37: Downloading a folder from the browser delivers its zip again, instead of failing with "produced no file".

  A browser has no folder to fill, so `download` of a folder from ARGUS runs the zip pipeline and hands over the one file it makes. The archive was looked for at `feeds/feed_N/pl-dircopy_M`, a path built from ids, but CUBE keeps a feed under its owner's home (`home/<user>/feeds/feed_N/…`), so the listing found nothing and every such download failed after the pipeline had run, leaving its feed behind. The archive is looked for in the archive job's output folder as CUBE records it (`output_path`, read by salsa's new `job_outputPathFetch`), and is handed over at its absolute path.

## 4.5.6

### Patch Changes

- 12d818a: Files behind /proc data links and .chrislinks open in image, gather, record, query --csv-to and a delivered file.

  Each of these found its path in CUBE without the one store-path resolver, so a path through a `pl-dircopy` link, or under a `/proc/jobs/…/data` path, was read or written at the wrong place. They ask `storePath_resolve`, as the file commands do: `image` reads a series behind a link; `gather` takes a `/proc` job's `data` folder as a folder, not a file; `query --patients @file` reads, and `--csv-to` writes, where the store keeps the path; so do the gather cohort, a `record` manifest and a file a surface delivers. `xxd`, `strings`, `sha256sum` and `md5sum` read through the same resolver instead of chili's link mapper, and still name the path as typed. `dcm` and `expect … tags` ask `storePath_resolve` directly; `dcm`'s `path_physical` wrapper is gone. A new check, `npm run lint:store-paths`, holds the rule in the source: above the store every call that reaches CUBE's files by path asks the resolver, or says it is handed a store path; no mount reads the store itself; and the dispatcher's one path resolver is `storePath_resolve`.

## 4.5.5

### Patch Changes

- 0598ad2: A folder download lists its folder once, not once for every file in it.

  A CUBE file is read by an id its folder's listing gives, and `pathFileId_resolve` listed the whole folder for each file, so a folder of N files cost N listings of N rows. Inside `fileIds_memoRun(operation)` each folder is listed once and shared by every read in it, in flight together or not; a folder that cannot be listed is listed again. Outside it nothing is kept, so a read after an edit lists afresh. `download` and `berth anchor` run their transfers inside it.

- Updated dependencies [0598ad2]
- Updated dependencies [0598ad2]
  - @fnndsc/cumin@3.30.6
  - @fnndsc/fond@0.6.2

## 4.5.4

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

## 4.5.3

### Patch Changes

- 0728336: A file in a run's output opens from RUNS through a link, as every pl-dircopy output holds: it reads where it is stored.

  A path under a node's `data` in `/proc/jobs` that passes through a `.chrislink` was read at the feed path with the link unfollowed, so CUBE found no folder (`Failed to initialize ChRIS context for files`) while `ls` of the same folder listed the file. Every reader and lister now asks one resolver, `storePath_resolve` in brasa, where a path is stored: `~` and relative paths, a mount's own answer (`/proc/jobs/…/data` is the job's output folder, through fond's new `VFSProvider.storePath_resolve`), and the store's links at any depth, in turn. `cat`, `wc` and the other text filters, `ls` and the listings ARGUS draws, the `/vfs` byte route, `download`, `cp`, wildcards, `dcm` and the berth's reads go through it, and the per-command copies of the `/proc` mapping and the link walk (`file_read`'s, `download`'s and `dcm`'s, and the berth's link walk) are gone. `cp` out of a node's data, refused before as a read-only file system, copies.

- dc6d0f9: A retrieve says why a series ended unconfirmed: the PACS sent nothing of it, or the watch on CUBE's progress was lost. Each such series carries `endCause` (`pacsSilent` or `watchLost`) beside its reason, so a caller can choose its words and next step by cause rather than by reading the reason's text.
- Updated dependencies [0728336]
  - @fnndsc/fond@0.6.1

## 4.5.2

### Patch Changes

- a8c6371: A retrieve nobody can be asked about ends its silent series after 60 seconds, each with its reason. With no one to answer "keep waiting?", a series the PACS sent nothing of, and CUBE has none of, ends `unconfirmed` saying `the PACS sent nothing for 60 s and CUBE has none of it`; a series the watch lost sight of keeps its own words. The silence the question reports is the whole silence since the PACS last sent anything, however many times the answer was to keep waiting, so a caller that waits up to a limit reaches it.

## 4.5.1

### Patch Changes

- c475eb2: plugin validate refuses a blank or overlong name, version, image, execshell, selfpath or selfexec, as CUBE does. An empty `selfpath` passed validation and was then refused by CUBE 6.11.0 ("This field may not be blank."); rule 2 now holds the text descriptors to CUBE's own model limits.

## 4.5.0

### Minor Changes

- de5a6bf: A CUBE fills itself from the plugin index in git, with a plan and one question; descriptors are checked before upload.

  `plugin sync [source]` reads FNNDSC/chris-plugins (or another index: a GitHub repository at a ref, a directory or `.tar.gz` in CUBE, or a host path), compares it with the connected CUBE and shows the plan — add, add beside an older version, skip, and the reports (newer here, a different descriptor, an image under another version, here but not in the index, a descriptor that fails the checks) — then asks once and uploads four at a time; it never deletes or changes a plugin already there, `--plan` stops at the plan, `--ref` pins the index, and a non-administrator sees the plan and the `sudo` line. `plugin validate` checks descriptors without a CUBE: the index's schema, CUBE's upload rules, the file name, case clashes and every image on its registry (`--offline` skips the last and says so). `plugin index` shows or sets the index sync reads. `plugin add` takes `--json <file>`, and a plugin URL in another CUBE is passed to CUBE's upload; every refusal carries CUBE's own reason. `plugin add` now lives in salsa and brasa: chili's `plugins add` hands its words to salsa, and chili's docker helpers are gone.

### Patch Changes

- Updated dependencies [de5a6bf]
  - @fnndsc/cumin@3.30.0

## 4.4.4

### Patch Changes

- e282d3a: A /proc/jobs path naming one feed resolves that feed alone on a fresh session, while the index builds behind.

  `ls /proc/jobs/feed_N` and a `cd` into a node's `data` waited on the whole feed index (minutes on a tenancy with many feeds) before answering (#1364). A path naming one feed now reads that feed's row and topology and answers; `/proc/jobs` itself still needs the index. `workflowFeedIDs_get` asks CUBE which feeds a workflow's jobs are in, for a search scoped to one run.

## 4.4.3

### Patch Changes

- c742135: An identity that sees thousands of feeds can log in again: the boot no longer waits on CUBE's slow feed list (#1280). The token check reads `users/` instead of the API root, which is the feed list and took up to 22 s for `chris`; a CUBE that does not answer the check is said to be silent, never to have refused the token. Each client reads its root once for every caller, and feed-list pages wait 120 s instead of chrisapi's 30. A cold boot walks the feed index behind the listening daemon, as a restored one already did, so the session answers the door before its 120 s wait runs out; a `/proc` read that arrives first joins the walk instead of starting a second.
- Updated dependencies [c742135]
  - @fnndsc/cumin@3.29.4

## 4.4.2

### Patch Changes

- e12598c: Finding jobs by pipeline run is complete about seven times sooner on a large account (#1253). Which pipeline run made each job is read again, behind the prompt, for jobs an older checkpoint lacked, and that read took hours.

  The jobs it lacks sit in a few big feeds (on one account three feeds held all 118k), and they are each feed's older jobs: CUBE lists a feed newest first, and an earlier pass had already learned the newest. The read now starts each feed where the unknown jobs begin instead of at its head, reads pages in parallel across all its lanes instead of one feed page after page, and reads a feed whole when the skip missed any. Measured on that account: about 5,000 jobs learned a minute, from about 700.

  `proc stat` says how far it has come while it reads: `pipeline runs : reading behind the prompt, 155/1061 pages`.

## 4.4.1

### Patch Changes

- eba14cc: A folder you just removed no longer comes back in `ls`. CUBE accepts a folder's removal (202) and finishes it a moment later; until then its parent still lists the folder, and a listing read in that moment (the `ls` after `rm -r`, a pane's refresh) was kept as current, so the removed folder stood in `ls ~` for as long as the cache trusted that listing.

  `rm -r` and `rmdir` now return once CUBE has finished: they wait, 15 seconds at most, for the parent to stop naming the folder, and say so in words if it still does (`CUBE accepted the removal of … but still lists it after 15s`).

  The listing cache also no longer keeps a listing that a change overtook while it was being read. A read takes a stamp before it asks CUBE (`stamp_take()`), and `cache_set(path, data, { since })` does not keep a listing whose folder, a tree above it, or the whole cache was invalidated after that stamp. brasa's VFS takes the stamp for an `ls` and for the refresh behind a stale one.

- Updated dependencies [eba14cc]
  - @fnndsc/cumin@3.29.1

## 4.4.0

### Minor Changes

- 02c20bf: Every function name now says what it does: the 462 that put a preposition where the verb goes are renamed (#1227).

  The style guide names a function `<subject>[Qualifier]_<verb>[Adverb]`. Names such as `answerRows_of`, `seriesUID_ofPath`, `options_toParams` and `ask_onPane` put a preposition in the verb's place, which names the result without saying whether the function derives, parses, builds or renders it. They are now `answerRows_derive`, `seriesUID_parse`, `options_convertToParams` and `askOnPane_await`. A preposition may still qualify the verb (`x_readFromCache`) or the object (`askOnPane_await`); it may not start the method.

  `npm run lint:rpn` (`scripts/rpn-prepositions.mjs`) refuses a function, `const` function or underscored method whose method is, or starts with, `of`, `to`, `with`, `from`, `for`, `by`, `as`, `in`, `on` or `at`, and CI runs it. The exported names change with no aliases kept: nothing outside this repository imports them.

### Patch Changes

- Updated dependencies [02c20bf]
  - @fnndsc/cumin@3.29.0
  - @fnndsc/fond@0.6.0

## 4.3.0

### Minor Changes

- e1d052d: ARGUS shows the kernel's cohort instead of keeping its own copy. Its GATHER, REMOVE, CLEAR, name and CREATE FEED presses send `gather add|remove|clear|name|feed`, and the band and the GATHER pane redraw from the `gather.cohort` model those verbs answer with, including a line typed at any chell on the session. ARGUS no longer writes `~/gather/current.json`.

  The kernel now fills in what the surface used to supply. `gather add` on a PACS path takes the series' description, modality, file count, patient and study from the query answer the path names (from the PACS mount's cache, so at most one CUBE read per query). A gathered folder is imagery when its name or place says it is a series, by the rule ARGUS's viewer uses, which now lives in `@fnndsc/menu` as `seriesFolder_is`. `gather feed [--title T]` makes the cohort's feed: series still at the PACS are pulled first, then one feed is rooted on every member, folders included. `gather name` answers with the cohort, and so does a `pull` that noted landed folders on it.

  `PacsVfsProvider.queryResult_fetch` is public, and `vfsDispatcher.pacs` names the PACS mount. `pacsQueryModel_build` moved to `builtins/net/query.model.ts` and is still exported from `query.ts`.

### Patch Changes

- a0fa450: A pipeline run with no `--compute` runs each node on a compute its plugin is registered on, not always `host`. It keeps `host` where the plugin has it, else takes the plugin's first. On a CUBE whose computes are named otherwise (ekanite's `argentum`), every `pipeline run` and `gather process` of a pipeline was refused until `--compute` was given (#1226).
- 46bc80d: Zod moves to 4.6.7: zod 3 carries a high-severity advisory with no 3.x fix, which failed every build's audit. The advisory is GHSA-mrhx-c7xc-m3w5, memory exhaustion while validating oversized constrained collections. The wire schemas read as before: `.catch` fallbacks, `.default` values, `.passthrough()` and the recursive DICOM tag parse were checked against zod 4. `dicomTagSchema` is typed `z.ZodType<DicomTag, unknown>`; schemas exported from `@fnndsc/menu` are zod 4 schemas, so code that names zod 3's types against them (`ZodTypeDef`, `SafeParseReturnType`) has to move too. A boundary reason now renders a symbol in a path instead of throwing. salsa's nested lockfile, which only the audit reads, overrides zod until a `@fnndsc/menu` built on zod 4 is published, and is back in step with salsa's `package.json`.
  - @fnndsc/cumin@3.28.6

## 4.2.1

### Patch Changes

- Updated dependencies [1e637f1]
  - @fnndsc/fond@0.5.0
  - @fnndsc/cumin@3.28.3

## 4.2.0

### Minor Changes

- 20cd854: The job index keeps which pipeline run made each job, and find asks it with -pipeline and -workflow, CUBE never asked.

  Each `/proc/jobs` job keeps its CUBE row's `pipeline_name` and `workflow_id` (a job run directly keeps null), saved in the checkpoint. Jobs restored from an older checkpoint are read again once, feed by feed on six lanes, behind the prompt. `find /proc/jobs -pipeline 'FreeSurfer*'`, `-pipeline ''` (a direct run) and `-workflow ID` answer from the index; a job whose run is not known yet is not judged, and `find` names how many on stderr instead of dropping them silently.

### Patch Changes

- Updated dependencies [20cd854]
  - @fnndsc/cumin@3.28.0

## 4.1.0

### Minor Changes

- e9d9540: Questions about runs are now answered from the session's job index with find over /proc/jobs, asking CUBE nothing. -plugin and -status test what a job ran and how it ended, so find /proc/jobs -plugin pl-dylld -status finishedWithError lists every failed run. A mount can answer a whole subtree for find; /proc/jobs does.

### Patch Changes

- Updated dependencies [e9d9540]
  - @fnndsc/fond@0.4.0
  - @fnndsc/cumin@3.27.20

## 4.0.6

### Patch Changes

- c7acb1b: A new find command walks the namespace through the listing cache and prints the paths its expression selects. Tests are -name, -iname, -path, -type and -newermt, bounded by -maxdepth and -mindepth, printed with -print or -print0, and joined by -o, ! and parentheses; a tree already seen is walked without asking CUBE. An unforced /proc/jobs roster check runs at most once a minute, and REFRESH still forces one.
  - @fnndsc/cumin@3.27.19

## 4.0.5

### Patch Changes

- b1bffe1: A warm `ls`, `cd` or `cat` asks CUBE nothing. Whether a path is a folder comes from the memoised folder lookup, not a fresh listing of its parent; a lookup that found nothing is kept as long as a listing; /etc's compute.yaml and passwd and the /usr/share plugin records are kept. /proc/workflows, which walked every workflow on the CUBE, is unmounted (docs/proc.adoc).
- Updated dependencies [b1bffe1]
  - @fnndsc/cumin@3.27.18

## 4.0.4

### Patch Changes

- d26f22c: Listing /proc/jobs and entering a feed no longer wait on CUBE: the roster check runs behind the answer after 250 ms. A session booted from a door's token keeps its folder lookups memoised, as a password boot always did; a lookup that finds no folder (a shared feed's own path) is kept 15 seconds instead of asked again by every caller; `ls` reads a listing once; a parent's fresh listing answers whether a child is a folder; the PACS server list is kept a minute. The terminal console's text is the transcript's size again.
- Updated dependencies [d26f22c]
  - @fnndsc/cumin@3.27.16

## 4.0.3

### Patch Changes

- 90b7688: REFRESH on the feed roster now walks the whole index even when pressed during a quick check for new feeds. Before, the press was absorbed into that check: it saw nothing new and its bar never said CHECKING CUBE FOR THE FEED LIST.
  - @fnndsc/cumin@3.27.15

## 4.0.2

### Patch Changes

- 9065319: A feed shared with you is marked NEW until you open it, across logins (#1065). RUNS leads with a NEW SINCE YOUR LAST VISIT block, each row marked with who shared it, and the bar counts them. Opening a feed takes its mark off, and CLEAR NEW takes them all. `proc feeds --new` lists them and `proc seen` clears them. Your own feeds and public feeds are never marked.
- Updated dependencies [9065319]
  - @fnndsc/cumin@3.27.13

## 4.0.1

### Patch Changes

- e29bf91: A feed shared to you is seen on your next look at the roster, not after the next ten-minute walk (#1058). The roster's delta reads each collection's newest page and walks whole when the total moved, so a share, an unshare or a deletion lands on the visit that follows it. `proc feeds <q>` matches a feed's title, its `feed_N` name and its id; a bare id the roster lacks is asked of CUBE live and adopted, or refused with why (not shared with you, or shared to a group you are not in). `ls /proc/jobs/feed_N` asks the same way. In ARGUS a RUNS filter that names a feed by id and matches nothing asks the session too: the row arrives marked, or the field says what CUBE answered. The roster frame gains REFRESH (`proc feeds --fresh`), and the bar says `CHECKING CUBE FOR THE FEED LIST…` while any walk runs and `FEED LIST CURRENT · n NEW` when it lands.
- a0f0160: Jump to a feed or a node by its number (#1061). `proc jump 639204` goes to the node, `proc jump feed_4389` to the feed, asking CUBE for anything shared since the roster was walked. A bare number that is both a feed and a node is never guessed: chell names both, and RUNS asks which. RUNS gains JUMP TO on the roster frame: it asks for the number, enters the feed, and selects the node once the graph is drawn, without moving the console's working directory.
- 1b93202: A large file downloads, and a file in a feed shared with you downloads (#1061). A file stream has no 30 s deadline any more: CUBE held a 3.7 GB DICOM's first byte for up to a minute, and the old deadline killed every attempt. A watchdog fails a transfer only after two silent minutes, and says so. A file in a colleague's shared feed is read through CUBE's file browser, which serves it where `/userfiles/` answers 403. `download` names the kernel's reason (a stall, a refusal, a file too large to read whole) instead of "Failed to download file", and a file over 256 MB is never read whole into memory after a failed stream. ARGUS's DOWNLOAD streams through the daemon with its length in the header, so the browser draws its own progress and the daemon holds nothing whole.
- Updated dependencies [e29bf91]
- Updated dependencies [1b93202]
  - @fnndsc/cumin@3.27.12

## 4.0.0

### Major Changes

- 1681476: A failed copy says why without the stack's internal markers (no more `cp: [StaticVfsProvider.cp …] | cp: …`). Underneath, every filesystem operation answers with a reason (#1001). fond adds the filesystem contract: `VfsErrno`, `VfsOutcome` and `vfsRefusal_text`, which keeps the shell's existing wording for each refusal. Mount operations (read, readBinary, write, mkdir, rmdir, rename, cp, and the new rm and rmTree) return an outcome instead of a boolean or `Result`. The dispatcher asks the fallback too, through its path resolver. fond also adds `MemoryVfsProvider`, a complete in-memory mount, and `VFS_CONTRACT`, the cases any mount must pass. salsa's mounts and dispatcher return outcomes, so its callers change (a major bump). A mount's own message travels as the reason, so every refusal reads as before. proc's unreachable `rm` becomes `feedJobs_cancel`.

### Minor Changes

- f6171f7: Nothing changes at the prompt: salsa's CUBE mount answers every filesystem operation, held to fond's contract (#1001). It now offers read, readBinary, write (which replaces), mkdir, rmdir, rename, rm and rmTree, each failing with the errno a disk would give. CUBE's own words carry over as the reason: its "File not found", and its refusal to overwrite on rename. A test runs fond's `VFS_CONTRACT` against the mount with CUBE faked in memory. The core's file tools move onto these operations next.

### Patch Changes

- 11853c6: Reading a folder as a file says `Is a directory`, on every mount (#1026). A home folder had answered with CUBE's words for a missing file, `/proc` and `~` with "No files found in directory", `/bin` with "Unknown /bin entry", and `/proc/jobs` with nothing at all and exit 0. The dispatcher now answers EISDIR for any failed read of a path its parent lists as a folder. /proc reads no folder or unknown name as empty text. The native mount keeps CUBE's words only for a path that is missing. cat names the path once.
- 423971a: Making folders with parents never puts one over a file or beneath one, and missing parents no longer fail the command. `mkdir -p a/b/c` had made the folders and still exited 1, because looking up a parent that was not there left its complaint on the error stack. `mkdir` now goes through the backend's filesystem. fond's mounts gain `mkdirTree` (a folder and its parents in one step, as CUBE makes them), and the contract holds it: EEXIST for anything already there, ENOTDIR beneath a file. A mount without `mkdirTree` is walked one parent at a time. Under `-p`, something already there counts as done only when it is a folder; a file is `File exists`. salsa's `folderPath_holder` names the nearest thing holding a path or a parent of it. The fs views (`mkdir_render` and its kin) live in fond.
- 77a914f: A refused removal names what the path is, where it had said `No such file or directory`. `rmdir` of a file says `Not a directory`, `rm /proc/jobs` says `Read-only file system`, and `rm /bin` says `virtual /bin directory`. `rm` and `rmdir` go through the backend's filesystem (#1001). rm removes a file or link with the mount's `rm`, and a folder only with `-r`: with `rmTree` where the mount offers it, else entry by entry, deepest first. Nothing there is fine under `-f`. A projection's path is its mount's to remove or refuse. The /proc/tags hints (setfattr untags a feed, rmdir deletes a tag) and the /bin refusal move into those mounts, so the core names neither. rmdir asks the mount's `rmdir`. The ChRIS-only folder probe (`folderExists.ts`) goes.
- 3175b3d: Writing into a missing folder says `No such file or directory`, as on a disk, rather than making the folders. `touch` and `mv` go through the backend's filesystem (#1001). touch writes with the mount's `write`. A file already there is kept as it is when no content is given, and a projected file takes text only. ARGUS makes `~/gather` before it writes the cohort there, and waits for it. mv moves into a folder the destination names, keeping the source's name. It says a missing source by name and passes the mount's refusal on once (CUBE cannot overwrite). The shared helpers (`entry_at`, `folderTree_make`) live in `builtins/fs/entries.ts`. The native mount drains what looking up a missing parent said, as `pathHolders_find` does.
- fb31bef: A folder and a file never share one path. CUBE lets them, and removing the folder then damages the file's record so every listing of the parent fails (CUBE #732). `mkdir` over a file answers `mkdir: cannot create directory 'X': File exists`, and beneath a file `Not a directory`. `touch` or a write over a folder answers `Is a directory`. `mv` onto anything that already holds the destination refuses (`Destination exists`). `cp -r` skips a file whose name a folder holds, with a warning. `rm` refuses a path that a folder and a file already share, removing neither. salsa's `pathHolders_find` names what holds a path.
- Updated dependencies [11853c6]
- Updated dependencies [ebd7b3e]
- Updated dependencies [423971a]
- Updated dependencies [a12c6fc]
- Updated dependencies [e1215ef]
- Updated dependencies [1681476]
  - @fnndsc/fond@0.3.0
  - @fnndsc/cumin@3.27.11

## 3.21.2

### Patch Changes

- e1deb53: Nothing changes for chell, ARGUS or porter users: the virtual filesystem's contracts and dispatcher now live in fond. fond's dispatcher knows no backend; salsa's CubeVfsDispatcher registers CUBE's mounts on it in the same order, so every path routes as before.
- Updated dependencies [e1deb53]
- Updated dependencies [5bb17f6]
  - @fnndsc/fond@0.2.0
  - @fnndsc/cumin@3.27.9

## 3.21.1

### Patch Changes

- 73c0087: A PACS series that arrives is no longer shown as ERROR. The retrieve watch always asks CUBE before it gives up on a series (with no retries, the default, it never did), a series not seen to finish and not yet in CUBE is UNCONFIRMED with its reason rather than ERROR, and the watch waits a minute (not fifteen seconds) for a PACS slow to begin. Progress messages carry an optional `reason`, shown on the ARGUS badge and in pull's summary. In ARGUS a fresh answer finding a series home in CUBE replaces a pull that ended badly, and a pull waiting on its first file paces again instead of drawing a still empty bar. After twenty seconds of silence a pull checks CUBE and then asks whether to keep waiting (a surface that cannot be asked waits a minute). ARGUS runs the PACS pane's pull and query as the operator's own acts rather than instrument traffic, so they can ask.
  - @fnndsc/cumin@3.27.4

## 3.21.0

### Minor Changes

- 1c8b92d: A feed's name and sharing, whole, in the kernel (#853, slice 1). `/proc/jobs/feed_N/title` is writable: its first line renames the feed (`touch --withContents=`, `edit`), and the roster says so at once. `setfacl` speaks every entry CUBE has: `-m u:<user>:r`, `-m g:<group>:r`, `-m o::r` (public) and `-m o::-` (private again); `-x u:<user>` and `-x g:<group>` withdraw a grant (a feed that held none is said). `chmod o+r` / `o-r` is the other entry spelled as a mode. `getfacl` shows users, groups and `other::`. A feed is also named by `/proc/jobs/feed_N`. `feeds share` is retired and refuses by name; SHARE's question no longer says a grant is permanent; the access and tag verbs get a help category. cumin gains `feedAccess_read`, `feedShare_group`, `feedShare_revoke` and `feed_rename`.
- e20fb09: A feed's note is a file (#831, slice 1b): `/proc/jobs/feed_N/note` lists beside `status` and `title`, `cat` reads it and `touch --withContents` writes it whole (its title stands), and `edit /proc/jobs/feed_N/note` opens it in the surface's editor and saves it back through the projection — a projected file is never uploaded into CUBE's store. `feed note edit` now edits through the surface's editor seam (`localEdit`) instead of spawning `$EDITOR` itself, so a browser surface can offer its own editor; a surface without one refuses by name. Fixed on the way: an empty `# Title:` line no longer takes the note's first line as its title.
- 59399fe: Tags are a vocabulary of folders under `/proc/tags` (#831, slice 4a). `ls /proc/tags` lists your tags (an unworn one too); `ls /proc/tags/<tag>` lists the feeds wearing it as links to `/proc/jobs/feed_N`, and `cd` through one lands in the feed. `mkdir /proc/tags/<name>` makes a tag, `rmdir` deletes one no feed wears ("Directory not empty" otherwise), and `mv` renames one. `setfattr -n tag -v <name>` no longer makes a tag: naming one that does not exist is an error naming the cure (`mkdir /proc/tags/<name>`). `rm` under `/proc/tags` is refused and names the verb that does the job. New builtin `rmdir` (empty folders only, as on Linux, on the store and in projections); `mkdir` and `mv` route a projection's paths to it, and a projection that makes or renames nothing refuses by name ("Read-only file system", "Invalid cross-device link"). The old read-only `/tags` projection is retired. cumin gains `tags_index`, `tag_create`, `tag_delete`, `tag_rename` over one cached index of the user's tags and their feeds.

### Patch Changes

- Updated dependencies [1c8b92d]
- Updated dependencies [ddbd551]
- Updated dependencies [32e3919]
- Updated dependencies [59399fe]
  - @fnndsc/cumin@3.27.0

## 3.20.1

### Patch Changes

- c371b47: A feed the roster gains after the topology sweep lands its jobs on its own: every roster sync (the watcher's delta, the full walk, a restored roster brought into service) queues the feeds it leaves without topology, and one detached walk at a time lands them behind the prompt — so a feed created after the sweep, or restored from a roster whose shard was never written, shows SIZE and TIME in the RUNS listing without anyone opening it. `proc stat` names the feeds still landing.
- Updated dependencies [fbb1579]
- Updated dependencies [576b948]
- Updated dependencies [4864a34]
- Updated dependencies [7fb4c21]
  - @fnndsc/cumin@3.26.0

## 3.20.0

### Minor Changes

- fbd3f0a: Data facts reader v2: a series in CUBE's PACS store is described by CUBE's own series record (asked once per patient) before any header is read, and each feed records `sourceFeed` when its data lies in another feed's output. Under DATA that lineage is drawn as a faint thread from the source feed's root (`joinFaint`: a thread, never a tube).

### Patch Changes

- Updated dependencies [fbd3f0a]
  - @fnndsc/cumin@3.25.0

## 3.19.0

### Minor Changes

- f571a14: The /proc index reads what each feed's data is, once: from the first file its root job made (by name, descending into a folder), the format, and for DICOM the modality and series description from one header read. It runs after the topology sweep, as each feed's topology loads, and after a checkpoint restore; what cannot be known yet is tried again, what is known to be absent is recorded with its reason.

### Patch Changes

- 8602c78: Reading a feed's data costs its first page, not its whole folder: the reader lists the first fifty folders, files and links of a level, reads a DICOM header from the first 2 MB of a file (the parse stopping at the pixel data), passes over XML reports, tries a few UID-named files as DICOM, and says when a feed's data lives somewhere this identity may not read.
- a8d0d99: The data-facts sweep reads in rounds: what a round cannot answer yet (a header that failed once, a read that ran out of time) is tried again after a pause, until a round records nothing and every header has had its tries. A single round had left 199 of 709 feeds unread for as long as the daemon lived.
- d1da8ac: `proc universe` carries what each feed's data is (`data`: format, and for DICOM modality and series description) once the index has read it. The reader follows a copy job's links (to files and to folders), reads newest feeds first, four at a time, gives a feed that never answers 45 s before moving on, records a DICOM-named file whose header will not read as DICOM with the reason, and stamps each record with its reader's version so a better reader reads feeds again.
- Updated dependencies [e7f82dd]
- Updated dependencies [0f9ae74]
  - @fnndsc/cumin@3.24.0

## 3.18.2

### Patch Changes

- e74ce1d: salsa: a new feed's output path belongs to the feed's owner, not the input's.

  Rooting a feed on data somebody else owns — a PACS retrieve lives under `/SERVICES/PACS/<server>/…` — predicted an output path of `/home/PACS/feeds/feed_N/…`, because the owner was read off the third segment of the INPUT path. The feed itself sat in the caller's own home, so the predicted folder was one nobody could list, and anything that followed the prediction looked at nothing.

  The owner now comes from the created feed, falling back to the old reading only when CUBE does not say. Found by a manifest that anonymized a PACS series and then asked what it had produced.

- 3320487: salsa: a touch carrying content REWRITES the file it finds.

  CUBE's upload does not replace. Uploading over a path that already held a file left the OLD content in place and still reported success, so anything written to the same path twice kept its first version forever — the surface's own cohort file was written on every change and had not changed since the first one. Content given for a path that already exists is a rewrite: the file there is removed first, and a removal that fails is reported instead of written over.

  chili's readout was the second half of the same lie. A touch that carried content now says it WROTE the file rather than created it, so replacing an operator's file never reads as making a new one.

- a010cb0: salsa: an absent annotations folder is an answer, not a fault.

  Summarizing a series looks for annotations under the series UID. Most series have none and the folder does not exist, which the summary already handled — but the failed listing was left on the error stack, and the dispatch boundary reads a command that leaves errors behind as a command that failed. So `dcm series` printed a complete, correct readout and exited non-zero.

  Found by playing a manifest: a workflow that reads a header stopped dead on a line that had just worked. The lookup now drains the miss it went looking for.

- Updated dependencies [7bba167]
- Updated dependencies [43b9440]
  - @fnndsc/cumin@3.23.0

## 3.18.1

### Patch Changes

- a4a38b1: A file under a `/proc` projection can be read. The proc provider resolved a node's `data` to the CFS file behind it and then handed that file back to the dispatcher, whose default provider is the host filesystem — which refused it; it now reads the target through `fileContent_get`, the door that knows both worlds. The engine's `file_read` (the daemon's `/vfs` route) resolves the path it is given, so a surface can read a file at the address the session uses for it.

## 3.18.0

### Minor Changes

- 9cf2ea2: `image <path>`'s text reflection now carries a thumbnail of the middle slice, so a TTY sharing the session shows the picture, not only the facts. The kernel reads the slice's pixels (`dicomSlice_gray` in salsa, uncompressed transfer syntaxes via dcmjs), window/levels to 8-bit with MONOCHROME1 inverted, and box-downsamples to a cell grid; brasa renders it as an ASCII ramp on any pipe or ANSI truecolour half-blocks (`▀`) on a colour terminal. Colour is a new declared surface capability: ARGUS declares it (its DOM console renders ANSI), chell reads its own terminal through chalk, a bare pipe gets the ramp. Compressed pixels say so in one line rather than pulling a codec into the kernel; an unreadable slice leaves the facts and no picture. The ASCII ramp is always the floor.

### Patch Changes

- @fnndsc/cumin@3.22.1

## 3.17.0

### Minor Changes

- 163e4b1: `pacs query --anon` stands in for what an answer says about a person, for demonstrating against a live hospital PACS. Record numbers and accessions become salted tokens, a name becomes a stand-in name of the same DICOM shape, a study date falls back to the first of its month and a birth date to its year. The substitution happens on the decoded payload, so the model a surface renders, the console table and any CSV all say the same thing. The salt is made once per daemon and never written down, which makes tokens stable through one demo and meaningless after it: an unsalted digest of a seven-digit record number is a second's work to reverse. DICOM identifiers are left alone, since they are never shown and are what the held-state reconciliation matches on.

### Patch Changes

- Updated dependencies [aa923c6]
  - @fnndsc/cumin@3.22.0

## 3.16.0

### Minor Changes

- af2df66: DICOM in the kernel: `dicomTags_read` parses a file's elements with dcmjs (dictionary names, VR, module group, PHI flag, decoded words, nested sequences), `dicomTags_summarize` tells constant from varying across a folder, and `dicomSeries_summarize` answers what a folder is as a series from its listing plus one header read (identity, modality, instance count, stack order from oxidicom's file names, geometry, transfer syntax, bytes, annotations by SeriesInstanceUID). Headers read once are cached by path.

### Patch Changes

- b9ec3aa: A retrieve watch measures quiet across the whole study, not per series. A PACS serves a study's series in turn, so every series still queued fifteen seconds after firing had no files and was declared unconfirmed: pulling a whole study reported every series after the first few as lost while pulling one series alone always worked. Silence is now evidence only when nothing has arrived for any series, the long stop counts from a series' first file rather than from the fire, and a reconnection no longer reads as silence.
  - @fnndsc/cumin@3.21.1

## 3.15.0

### Minor Changes

- 612c052: A path walk over a projection path (`/proc`, `/net/pacs`, `/etc`, `/usr/share`) no longer litters the console with a cumin context-init failure for every ancestor. `files_getGroup` asked the raw CUBE-files layer to build a folder context for each segment while resolving links — `cd` into a `/proc` job did it once per ancestor — and a projection has no CUBE folder, so each attempt failed three lines at a time. The dispatcher now answers `path_isVirtual`, and `files_getGroup` returns "no such group" for a projection path without troubling cumin, since the projection's own provider is what lists it.

### Patch Changes

- Updated dependencies [711e1b3]
  - @fnndsc/cumin@3.21.0

## 3.14.0

### Minor Changes

- 6cd5ab1: feat(salsa): index movement never holds the lane — `feedInstances_ensureStarted` starts a cold feed's topology walk and returns `pending`, the walk runs detached and deduped, a failure is named in the load register, and `feedGraphData_ensure` reports readiness instead of waiting
- 57ba039: fix(salsa): `proc refresh <feed>` keeps the feed's roster row and evicts only its topology — a feed seen through the public listing is not in the own-feeds endpoint, and a refresh that removed the row and could not re-read it left the feed "not found" after its re-walk; the row is re-read from the own feeds, then the public ones
- adf8cc1: feat(salsa): a feed's topology walk fetches four pages at once (`FEED_WALK_IN_FLIGHT`), so a 58,760-node feed that walked for 28 minutes sequentially on a 2.8 s/page CUBE lands in about a quarter of that; the global sweep keeps its sequential, resumable loop
- 98ab832: feat(salsa): `procRoster_syncStart` starts the roster sync and returns at once, deduped with a sync in flight and named in the cache while it runs; `procRoster_sync` still waits for callers that must

### Patch Changes

- Updated dependencies [6cd5ab1]
- Updated dependencies [57ba039]
- Updated dependencies [adf8cc1]
- Updated dependencies [98ab832]
  - @fnndsc/cumin@3.19.0

## 3.13.0

### Minor Changes

- f5c16fe: fix: a listing says what it could not read, and cat reports instead of crashing

  **A listing that could not read part of itself says so.** `ls` asks a folder for its directories, its files and its links, and a refused sub-listing was being dropped for looking like an empty one — so the home root whose file listing CUBE refuses rendered its folders alone, as though that were everything. The provider now names what it could not read (`Cannot fully list <path>: could not read files (Internal server error)`) and the listing carries that reason with the entries it did get.

  **`files_listAll`'s `null` meant three things** — an empty folder, a folder that is not there, and a folder the server would not describe — and nothing above it could behave correctly on one word that means all three. `files_listOutcome` says which: `listing`, `empty`, `missing`, `refused`. `files_listAll` stays as the lossy wrapper, but a refusal now throws rather than passing for absence.

  **A file is deleted by its id**, not by finding it in a listing first. The folder whose listing the server refuses is exactly the one an operator needs to clear, and a delete that walks the parent cannot help there. `chrisIO.file_deleteById` is the new door; other asset kinds still resolve through the group.

  **`cat` reports an unreadable path instead of ending the session.** A read that threw — a path that cannot be resolved, a server that refuses — escaped as an unhandled rejection that dumped an axios request object, auth header included, and killed the process. Each path is now resolved and read inside its own guard: the failure is reported like any other unreadable file, the rest of the line still runs, and nothing is dumped.

### Patch Changes

- ec3ef9f: fix: a listing shows what is there — no silent page limits

  `ls /net/pacs/queries` answered with 100 of 1,817 stored queries and said nothing about the other 1,717. That was one symptom of a pattern: callers reaching a single-page list call with a literal limit and returning the page as though it were the collection.

  **The default is now the collection.** A caller that names no limit gets a walk to exhaustion, not the first twenty. A caller that names one gets exactly that page, marked `incomplete` with what it is showing of what exists — a bound the surface can state rather than a truncation nobody sees.

  **A walk that stops says where.** CUBE fails some collection queries past an offset (measured: `userfiles` answers to offset 800 and returns 500 at 1000). The walk keeps what it gathered and reports where it stopped, rather than handing back a prefix that reads as an ending. A walk whose _first_ page fails is still a failure, since a listing that never started is not a short listing.

  **Three callers fixed:**

  - `pacs status` searched the first 200 queries for a matching expression, so anything older answered "not found". It walks now — verified live against a log of 1,897, finding query 3.
  - `getfacl` read a feed's first 100 grants. A hundredth name is not a natural place for that answer to stop.
  - A `ts` node's join edges are read from its parameters, which were fetched one page deep. A node with more parameters than a page silently lost its edges — a graph drawn short.

  **And a gate**, `npm run lint:listings`, in CI: a literal `limit` above one reaching a single-page list call fails the build unless the line says `listing-bound:` and why. Two bounds are declared today; both are exact-path lookups, not collections.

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

- Updated dependencies [f5c16fe]
- Updated dependencies [ec3ef9f]
- Updated dependencies [5a339f0]
- Updated dependencies [17964a9]
  - @fnndsc/cumin@3.18.0

## 3.12.1

### Patch Changes

- aa25502: The process cache records the compute resource each plugin instance ran on (from the CUBE list row), and the `feed.dag` model carries it per node (`mixed` for a group whose members ran on different resources), so a surface can hue a graph by where its work ran.
- f8d1b1c: Index movement is annunciated: a feed's first-visit topology load (`feed 812 indexing: 3400/20000 17%`) and roster arrivals (`+feed 812`, feeds created since or newly shared) reach the prompt context's `procWarmup` segment — `feed`, `arrived`, and `sweeping` so a renderer can tell a sweep from a load — and the chell prompt renders both. The process cache keeps the two registers (`feedLoad_progress/clear/get`, `arrivals_note/recent`); the salsa feed walk and roster syncs feed them.
- aaf0159: `/proc` synthesized files (a node's `log`, `params`, `status`) now serve their UTF-8 bytes through the binary read path, so byte readers such as the daemon's `/vfs` route see the same content `cat` does.
- 85c6813: The session-state context (working directory, feed, plugin, PACS server) is owned by the process once loaded: its files are written for the next process to restore from, never re-read mid-session. Two daemons of one identity shared a working directory through `cwd.txt`, and a `cd` in one moved the other. Identity (user, URL) still reads from storage; a connect reloads everything.
- Updated dependencies [f73e6c2]
- Updated dependencies [3afaa65]
- Updated dependencies [5b4b7db]
- Updated dependencies [eaf6c67]
- Updated dependencies [aa25502]
- Updated dependencies [f8d1b1c]
- Updated dependencies [85c6813]
  - @fnndsc/cumin@3.17.0

## 3.12.0

### Minor Changes

- 25c4ebc: Faster daemon entry. A restored `/proc` roster now goes into service on a delta (feeds newer than the highest restored id) instead of a full feed-index walk; the full walk runs behind the listening daemon and reports how many feeds moved while it was away, each refreshing on its next visit (`procRoster_bootSync`; `procRoster_sync` now returns the feeds it brought in or found changed). The rendered `/etc/group` projection lives in the listing cache, so it survives a restart with the listings: past its freshness window it serves at once and re-renders behind itself, and a local membership change still forces a synchronous re-render. The listing checkpoint accepts any JSON payload, not only listings.

### Patch Changes

- Updated dependencies [25c4ebc]
  - @fnndsc/cumin@3.16.1

## 3.11.0

### Minor Changes

- cece0dc: `/proc` freshness is now visit-driven. A revisit to `/proc/jobs/feed_N` (or a `feed diagram` re-render) is a delta, not a re-crawl: one feed-row fetch, and only when the job counters moved, a `min_end_date` walk of the nodes created or finished since the last visit plus an `active=true` sweep of the nodes still running. Nodes a dynamic pipeline spawns after the first load now appear on the next visit; previously they were invisible until `proc refresh`. Settled feeds are re-checked at most once per ten minutes, so work appended to a finished feed is still seen. A `/proc/jobs` visit (and `proc feeds` / `proc jobs list`) picks up feeds newer than the highest known id, and walks the whole index once the roster is older than ten minutes, so a feed shared later still appears.

### Patch Changes

- 920e0ac: Checkpoint integrity: a snapshot whose topology-loaded feeds are missing from its roster is refused (never overwrite a good checkpoint with an amputated one), and an empty public-feeds walk while public feeds are already known is treated as a failed source — the known feeds are kept and a warning raised — instead of authoritative absence that removed every public feed from the roster.
- 97af423: Watches: a surface can keep a running feed live. New wire pair `watch` / `unwatch` (subject = `/proc/jobs/feed_N`, owned per surface, released on detach) and a `watched` report (`live` | `settled` | `stale`). While anyone watches a feed the engine samples it on an adaptive cadence (3 s while it changes, backing off to 30 s when quiet), and whenever a visit changes the cache it publishes the refreshed `feed.dag` model to every surface as a session-bus envelope from the `daemon` surface, off the scrollback. A feed that settles reports `settled` and the watch ends; a failed sample reports `stale` and keeps trying. `proc watch <feed>` / `proc unwatch <feed>` are the console forms (`proc watch` lists). The engine gains an ambient event bus for events it originates on its own. Feed visits within one second of each other now share one sync, and `feedVisit_sync` reports whether it succeeded.
- Updated dependencies [920e0ac]
- Updated dependencies [7a0f06e]
- Updated dependencies [c716624]
- Updated dependencies [cece0dc]
  - @fnndsc/cumin@3.16.0

## 3.10.1

### Patch Changes

- 1bc0953: `ls` on a ChRIS link (`~/public`, `~/shared`) follows the link instead of rendering the link entry itself: the parent-cache leaf shortcut no longer captures links, so resolution falls through to the dispatcher's PathMapper. Native listings are also name-deduplicated (CUBE's links search can return the same row twice, observed on /PUBLIC).
- Updated dependencies [44ba77a]
  - @fnndsc/cumin@3.15.1

## 3.10.0

### Minor Changes

- 1d600ac: An archive that cannot run no longer leaves a feed behind, and says the right
  reason for not running.

  Live testing found both. `download <dir>` from a browser reported that the
  `zip v20240311` pipeline was not registered, directly below a line explaining
  that one of its nodes was not registered on the target compute environment. The
  pipeline was present; the advice to fetch it from the store was wrong. Every
  `pipeline_run` failure had been collapsed into the one message.

  `pipeline_readiness` in salsa answers whether a pipeline exists and could be
  prepared, distinguishing _unregistered_ from _registered but unpreparable_ —
  different problems calling for different actions.

  Preparing a pipeline needs no previous instance, so readiness is now checked
  _before_ the feed is created. The failed run above had already created a feed
  that nothing then used, leaving litter in a feed list and a copy in the compute
  graph asserting an analysis that produced nothing.

  A run that fails after its feed exists now removes it, and names the feed when
  removal fails. A run that merely exceeds its time limit is left alone, since it
  may yet finish and deleting would remove the feed from under a running job.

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

- 2bb9c29: Registered pipelines gain a durable package store: a warm-up tail sweeps the registry after the topology index settles, fetching only never-seen pipelines and checkpointing identity plus registered manifest to a local CUBE-keyed file. The `/usr/share/packages/<pipeline>` tree serves each pipeline's fields and canonical `manifest.yaml` from that store, and `pipeline diagram` answers from it with no wire traffic at all. The same settlement tail also resolves every unresolved topological-join edge in the background, so a feed's first diagram — however large — renders from cache.
- 3125517: A dropped retrieve watch is no longer reported as a failed pull.

  Pulling a 22-series study reported `0/22 series complete` with every series
  marked `ERROR` — and the CUBE path report printed immediately below it listed
  four of those same series with real paths and file counts. The retrieves were
  fine; the watch had died.

  One websocket failure marked every in-flight series `error`, because
  `RetrieveStatus` had no value meaning _the client stopped watching and does not
  know the outcome_. The code knew the difference — a comment in `pull` says a
  watch failure "is usually cosmetic, the PACS keeps pushing and CUBE keeps
  registering after detach" — but nothing downstream acted on it.

  A lost watch now marks its series `unconfirmed`. The confirmation loop, which
  already asks CUBE about series whose confirmation went missing, now asks about
  these too: a series CUBE reports as stored is `pulled`, with its file count and
  path, whatever the watch managed to see.

  What remains unconfirmed is reported as unknown rather than lost — `? … [WATCH
ENDED — may still be arriving]` — and does not fail the command, because
  nothing in the client knows that it failed. A series that was never fired is
  still a real failure and still fails the command.

- 2c38d8b: Three relations CUBE owns that the namespace could not reach are now projected.

  **`/proc/workflows`** — instantiated pipelines, beside the jobs they own. A
  workflow names the pipeline it ran and owns the plugin instances the run
  created, which is runtime state, so it sits with `/proc/jobs` rather than with
  the pipeline definitions in `/bin`. It projects as a directory of links: the
  `pipeline` entry into `/bin`, each entry under `jobs/` into `/proc/jobs`.
  Nothing restates a job's own representation. Links are lazy — a listing names a
  link without paying to resolve it.

  **`/tags`** — the tags themselves. A tag is a first-class user-owned resource
  pointing at many feeds, so projecting it inside a feed would flatten a
  many-to-many and make editing ambiguous about which copy changed. One object,
  one path.

  **`/usr/share/<plugin>`** — a plugin's version-independent identity: authors,
  licence, type, repository. `/bin` stays flat; nesting versions under a plugin
  directory would make an executable a directory, which is the application-bundle
  trick and costs a permanently divided view. The Unix answer was already here —
  `/bin` holds executables and `/usr/bin` holds their help text — so metadata
  extends that parallel tree. A name given with a `/bin` version suffix resolves
  to the version-independent record.

- b39b584: A dropped retrieve watch reconnects instead of giving up.

  The LONK socket is only how a client watches a retrieve; the retrieve itself
  runs on the server and is unaffected by the socket dying. Losing the view was
  nonetheless the end of the watch — which is why a 22-series study failed where
  a 2-series one did not: a longer retrieve gives the socket more chances to
  drop.

  A dropped socket is now reopened, up to three times, and re-subscribed to the
  series still in flight. Nothing is re-fired: those retrieves were never lost.
  The reconnection is announced, because a silent one during a long pull is
  indistinguishable from a stall.

  Only when reconnection is exhausted does the watch stop, and it still records
  the remaining series as `unconfirmed` rather than failed.

### Patch Changes

- a78b5ee: Everything under a job's `data` link now belongs to the link's target.

  `ls /proc/jobs/feed_N/<plugin>_<id>/data` silently re-listed the instance
  directory (status, params, log, data) instead of the job's output space, so
  a browser rooted at the link showed the wrong entries and built nonsense
  paths like `.../data/log` from them. The proc provider now recognizes the
  `data` segment anywhere after an instance and delegates the whole subtree —
  listing, text reads, and binary reads (new `readBinary`, so images in an
  output space render) — to the resolved CFS target path.

- 56ade16: Pipeline diagrams are cached per client keyed by pipeline id (registered pipelines are immutable, so the first build is the only CUBE traffic a diagram ever costs a session), and a fully settled feed's diagram now renders from the process cache with no status refresh at all — the refresh runs only while some instance can still change.
- Updated dependencies [1c195a7]
- Updated dependencies [e58bf58]
  - @fnndsc/cumin@3.15.0

## 3.9.0

### Minor Changes

- 386b28c: Walker edge hardening from post-merge review. `ListPage` gains `fetchedCount` so a page whose malformed rows were dropped client-side still advances the walk by what the server served, closing a refetch/early-termination gap in `listPageFlexible_wrap`-backed drains; `pluginPipingsPage_get` exposes the piping list with its pagination signals and the manifest and diagram projections use it (the diagram's `limit: 1000` single-shot now drains fully). A shared `collectionPage_wrap` replaces five hand-copied collection-to-ListPage transcriptions. Salsa's pure PACS folder grammar moves to a dependency-free `pacsGrammar` module exposed as the `./pacs-grammar` subpath, so test mocks forward the real functions instead of maintaining copies.

### Patch Changes

- Updated dependencies [386b28c]
  - @fnndsc/cumin@3.14.0

## 3.8.1

### Patch Changes

- b20fa64: Pagination completion: `listPages_drain` joins `listPages_walk` for callers that need a whole collection, and `ListPage` gains an optional `hasMore` hint so a walk survives servers that cap the requested limit. Cumin's own remaining loops (groups, group members, current-user memberships) now ride the shared walker, the peer-store link follower gains a cycle guard and a reported page cap, and the single-shot `limit: 1000` reads in feed resolution, feed comments, workflow creation, and pipeline manifests now drain every page instead of silently truncating at a guess.
- Updated dependencies [b20fa64]
  - @fnndsc/cumin@3.13.0

## 3.8.0

### Minor Changes

- b0b478b: PACS payload and path-grammar consolidation. Cumin gains `dicomPayload`, the one home for DICOM query-payload interpretation (tag unwrapping including the DICOM-JSON `{Value: [...]}` form, study and series array location, UID lookups), replacing four diverged private copies. Salsa's `pacsHelpers` becomes the single authority for the PACS folder grammar, adding `folderUID_get`, `queryLabel_extractFromFolder`, and `queryFolderName_build`; the query path a surface builds now always matches the name the listing shows, including the title fallback the old builder lacked. Brasa's `pacsUtils` and `query` builtins consume the shared helpers; `pacs_tagValueExtract` remains as a compatibility alias.

### Patch Changes

- bb4e06a: One pagination loop for the wire contract: `listPages_walk` joins `ListPage` in cumin's chrisapi contract, owning offset advancement, total latching, and termination for every paginated CUBE read. The six hand-rolled loops in salsa (five in the /proc VFS provider, one in job search) now consume it, so page-walk edge cases have a single tested home.
- Updated dependencies [b0b478b]
- Updated dependencies [bb4e06a]
  - @fnndsc/cumin@3.12.0

## 3.7.0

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

- Updated dependencies [14f8ee8]
- Updated dependencies [69b0617]
  - @fnndsc/cumin@3.11.0

## 3.6.1

### Patch Changes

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
- Updated dependencies [5285bd5]
- Updated dependencies [919648f]
  - @fnndsc/cumin@3.10.0

## 3.6.0

### Minor Changes

- 590a943: Converge the two PACS retrieve watchers onto one engine. pull's battle-tested LONK machinery (bounded, retried firing; stall/timeout/no-activity detection; storage confirmation; refire loop) moves into salsa as the presentation-free `retrieve/watch` module; the `pull` builtin becomes a thin consumer rendering engine events onto its sink, and the PACS VFS provider's `cp` drops its 5-second polling watcher for the same engine, gaining firing retry, LONK push, and the idempotency skip. The convergence surfaced and fixed two latent defects that had made PACS `cp` unusable on real paths: the source parser assumed paths without the `/queries/` segment and rejected every real listing path, and the file downloader only consulted the userfiles collection, so PACS files under `/SERVICES` read as "not found"; it now falls back to the PACS files collection. Supporting dedup: cumin gains `retry_untilValue` (the one bounded-backoff loop) and `seriesStorage_resolve` gains bounded re-probing, replacing the per-package storage-resolver copies; the `_qid:` parser is now shared from salsa.

### Patch Changes

- 2e60785: Cache the `/etc/group` projection per CUBE connection for five minutes,
  invalidate it after ChELL membership changes, and show semantic inspection
  progress while an uncached projection is resolving.
- 66bc932: Add ChELL group membership commands and include current CUBE usernames in the
  live `/etc/group` projection.
- d0ac04f: Preserve failure causes and tighten cache contracts. Errors that were replaced by generic messages now carry their real cause: controller and handler creation failures name the underlying error instead of "no ChRIS context", `cat` shows the actual fetch failure, docker command failures surface stderr detail, context-set errors actually print, settings load/save failures are announced instead of silently using defaults or losing changes, unreadable berth and discovery files are named instead of reading as "no daemon", token-file read errors are distinguished from the logged-out state, and resource deletes report why they failed. Every remaining deliberate error absorption now carries a dated adjudication comment. Cache contracts: the PACS provider's decoded-query cache caches settled results only and is size-bounded; the object-context factory gains an eviction hook (`objContext_evict`) for deleted plugin or feed ids; `mv` and `cp` invalidate the whole affected listing subtree; and a new PACS query invalidates the cached `/net/pacs/queries` listing so it appears in the next `ls` immediately.
- 886f09c: Fix stale directory state in long-lived daemons. Folder object contexts are no longer cached in the cumin context factory: folder paths are not stable identities in CUBE (deleting and re-uploading a directory assigns a new folder id), so a group bound at first touch kept serving the dead folder for the life of the process, which in a calypso daemon meant a freshly uploaded directory listed as permanently empty and `ls -f` could not recover it. Plugin and feed contexts keep their stable-id cache. The listing cache gains `cache_invalidateTree`, and `rm` and directory uploads now invalidate the whole affected subtree, so a delete-and-re-upload cycle cannot serve still-fresh nested listings from the old tree. The salsa native provider also distinguishes a missing folder from an empty one: when every sub-listing comes back empty it probes the parent, and a nonexistent path reports "No such file or directory" instead of rendering as an empty directory.
- 50e9bb1: Make CUBE group membership commands name-first and batch-capable. `group members`, `group inspect`, `group adduser`, and `group removeuser` now accept an exact group name or a numeric ID; add and remove accept multiple usernames, report every result, and make already-satisfied membership changes successful no-ops.
- d0ac04f: BEHAVIOR CHANGE: failures no longer read as empty results. Commands that previously printed nothing and exited 0 when a fetch failed now report the error and exit non-zero, following the codebase's `Result<T>` pattern throughout. Affected surfaces: listing a PACS study or series that does not exist errors instead of showing an empty directory; `store list`/`store search` and `compute list` error when the store or CUBE is unreachable instead of showing no entries; plugin registration no longer defaults to the `host` compute resource when the compute fetch failed; `rm` on a feed fails when running jobs could not be cancelled instead of claiming success; a recursive scan that cannot list a subtree reports the exclusion instead of silently omitting it; batch job-status gaps and disconnected status fetches push visible warnings; the native VFS distinguishes "folder absent" from "could not verify" so probe failures no longer masquerade as missing directories; `cp` fails when path resolution fails rather than proceeding with a guessed path; join-edge resolution retries after a transient failure instead of permanently recording no joins; and the remote client reports invalid daemon messages instead of silently dropping them. Exit codes are now truthful end to end: `ls` reports an error status when any listing fails instead of aggregating failures into success, and `chell -c` derives its exit code from the command's envelopes, so a failed one-shot command exits non-zero even when the builtin did not set an exit code itself.
- 0e92d4d: Persist and reconcile daemon `/proc` checkpoints, fix wildcard listing of
  virtual executables, keep remote admin prompts on their originating surface,
  add a Unix-style `id` builtin for the current CUBE UID/GID projection and group
  memberships, and make versioned-plugin help, parameters, and README output
  compose correctly through terminals, pipes, and redirects.
- fa81126: Retain failed `/proc` topology sweep state and add `proc retry` to continue at
  the failed page without repeating already successful pagination work.
- Updated dependencies [66bc932]
- Updated dependencies [8ec8a4b]
- Updated dependencies [d0ac04f]
- Updated dependencies [886f09c]
- Updated dependencies [d0ac04f]
- Updated dependencies [22db63f]
- Updated dependencies [0e92d4d]
- Updated dependencies [590a943]
  - @fnndsc/cumin@3.9.0

## 3.5.5

### Patch Changes

- Carry backing resource IDs on VFS entries so cache-only virtual executable
  summaries can retain stable Pipeline identity.

## 3.5.4

### Patch Changes

- Add a lightweight registered-manifest projection, exact targeted Pipeline
  slug resolution, and connection-scoped manifest and hosted-plugin metadata
  caches.

## 3.5.3

### Patch Changes

- Project registered pipelines as typed invocation manifests, validate and merge
  sparse parameter/resource overlays, and create Workflows from complete node sets.
- Preserve plugin parameter values as typed data through Cumin execution.
- Updated dependencies
  - @fnndsc/cumin@3.8.4

## 3.5.2

### Patch Changes

- Export a typed feed-creation result so PACS, plugin, and future pipeline
  workflows can share the same feed/root identity contract.
- Updated dependencies
  - @fnndsc/cumin@3.8.3

## 3.5.1

### Patch Changes

- 6f0833a: Release the coordinated ChELL stack with deterministic `/proc` topology progress, complete visible-feed indexing, safe warm-up query gating, remote one-shot command completion, and refreshed daemon documentation.
- Updated dependencies [6f0833a]
  - @fnndsc/cumin@3.8.1

## 3.5.0

### Minor Changes

- e630f79: Draw registered CUBE pipelines with `pipeline diagram <id|name>` or the `/bin` shorthand `<pipeline> --diagram`. Bare output uses the same shallow tree machinery as feed diagrams, `--withargs` appends stored non-null plugin defaults, and `--signalflow` emits the same SignalFlow YAML dialect as feeds. `feed diagram <specifier>` is now a shallow alias of `feed tree`; feed graph commands accept IDs, `feed_N`, exact or unambiguous title searches, and infer the feed from the current `feed_N` directory when omitted.

### Patch Changes

- Updated dependencies [e630f79]
  - @fnndsc/cumin@3.8.0

## 3.4.0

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

- 01ab743: `feed tree` now builds the DAG **cache-first** from the warm ProcCache instead of
  re-crawling the feed on every call. It reuses already-loaded topology, fetches feed
  metadata only when missing or a placeholder, refreshes volatile status cheaply (one
  feed-scoped list call, active nodes only) when reusing a warm cache, and resolves join
  edges lazily. New salsa exports: `feedGraphData_ensure`, `feedMeta_ensure`,
  `feedInstances_ensureLoaded`, `feedStatus_refresh`.

### Patch Changes

- Updated dependencies [a1f6694]
  - @fnndsc/cumin@3.7.0

## 3.3.0

### Minor Changes

- 0d358c5: /proc now caches settled job status. A finished plugin instance
  (`finishedSuccessfully`, `finishedWithError`, `cancelled`) never changes, so its
  status is kept permanently once observed. Consequences:

  - Listing a fully-finished feed under `/proc/jobs` is instant — no status calls.
  - Live status for active feeds is refreshed with a single feed-scoped list call
    (the list response already carries `status`) instead of one detail fetch per node.
  - Reading a settled instance's `status` returns the cached value without an API call.

### Patch Changes

- Updated dependencies [0d358c5]
  - @fnndsc/cumin@3.6.0

## 3.2.6

### Patch Changes

- The PACS VFS content reader parses query folder ids with the same helper as the listing provider; `cat metadata.json` inside `/net/pacs/queries/...` directories works again (it failed with "Invalid query ID in path" on the modern `<desc>_qid:<id>` folder naming).

## 3.2.5

### Patch Changes

- Test coverage lock-in: global coverage ratchets raised and a 60% per-file floor enforced in CI. No runtime changes.
- Updated dependencies
  - @fnndsc/cumin@3.3.0
