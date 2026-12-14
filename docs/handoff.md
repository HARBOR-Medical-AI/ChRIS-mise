# Active project handoff: the BLT on Oracle (OpenShift + ChRIS + Orthanc), stratus, and berths

- Last updated: 2026-12-13
- Read first in a new session. For this campaign, then read D18 (and D13, D14, D16) and *ChRIS profiles* in `docs/stratus.adoc`; for berths, `docs/berths.adoc`; for any screen, the top of the Status table in `apps/argus/docs/aegis.adoc`.

This file is the handoff between sessions and between models. It says where the work stands and what to do next, with the facts a fresh context needs. The designs live elsewhere: [stratus.adoc](stratus.adoc) (the substrate, its verbs, profiles, ChRIS on any host), [berths.adoc](berths.adoc) (per-person containers), [dev-bastion.adoc](dev-bastion.adoc) (the cohort loop and the stand-in spoke), [bastion.adoc](bastion.adoc) (the Hub and spoke hosts).

## The truth, 2026-12-13

**tug, first slice (this PR, not merged, not published):** `porter --tug` and `@fnndsc/tug` (`apps/tug`, a thin bin over `@fnndsc/porter/tug`) serve one stratus session for the local account on loopback (port 4182), opened by a one-time address taken for a `tug_session` cookie (HttpOnly, SameSite=Strict), Host and Origin held to loopback, none of porter's ChRIS routes, ARGUS landing on TRUSTED DOMAINS, the session's stratus records shared with the operator's own (`$XDG_STATE_HOME/stratus`, ruled 2026-12-13; only the door's state is under `$XDG_STATE_HOME/tug`), the session read-only with MANAGE raised by a confirmation at the local door (the door reads THIS NEEDS MANAGE MODE at both doors) (`CALYPSO_ELEVATION_CONFIRM`, `elevationBy: "confirm"`). Design: [tug.adoc](tug.adoc); records 0019 and 0023. porter's ChRIS mode is unchanged and keeps `/switch` until tug works. Open: opening a browser (needs the operator's ruling: no sanctioned launcher; tug prints the address); `tug console` and `tug console --play` (the terminal form, asked 2026-12-13, its own PR); the first publish of `@fnndsc/tug` needs its trusted publisher on npmjs.com, and `make verify-npm` reports it missing until then.

**Merged 2026-12-13, #1652–#1660, published and deployed nowhere yet; proven on the fake cloud and unit tests only, no live OCI walk:**
- OpenShift tiers on the TD controller's SIZE: COMPACT, BASIC, STANDARD (#1652, #1655, #1658).
- A cluster's NFS file store: OCI File Storage (`oci-fss`), ChRIS's storebase on it with `fslink`, the file system kept at teardown (#1653; `stratus.adoc` D19).
- A control plane of 1 or 3 nodes, never 2 (#1654); every worker added after the install (day-2), and `cluster grow` (#1657).
- `chris deploy <name> --on <cluster>` with the chart's images unpinned (#1656).
- CUBE's public address on a cluster: `--cube-host <fqdn>`, cert-manager and Let's Encrypt (`--acme-email`, `--issuer`), CUBE ADDRESS on SIZE (#1659, #1660; D20).

**Decided 2026-12-13 (the operator): door B. CUBE is never exposed publicly; porter is the sole public entry.** CUBE stays internal to its cluster (or VM network), and a public name and its certificate belong to porter. D20's `--cube-host` / `--acme-email` on a cluster, CUBE ADDRESS on SIZE, and the VM's `--host` are to be redesigned around porter; porter on a cluster is issue #1098. Until then nothing new is built on a public CUBE.

**The follow-up PR to #1659/#1660** (this file's update rides in it): CUBE's sign-up is off on a cluster as on a VM (`DISABLE_USER_ACCOUNT_CREATION: "true"`), the smoke test user made in CUBE's server pod by `kubectl exec` (program on stdin), so `helm`, `kubectl` and `uv` must be on the host; `cluster teardown` removes the A record a ChRIS deploy wrote in the cluster's zone and names one the operator added elsewhere; `tenant.mise` defaults `CUBE_HOST`, `ACME_EMAIL` and `ISSUER` to empty and passes each option only when given (`${CUBE_HOST:+--cube-host ${CUBE_HOST}}`, brasa's POSIX `:-`/`:+`), so a replay never moves a chosen host back; `pfcon.pman` said plainly to be chart 1.0.8's key (pman 6.1.0 still runs beside pfcon 5.2.3 there).

**Open with the operator:**
- The deployment chapter's node table (`~/Projects/architecture-design`) against the tiers and the 1-or-3 control plane that shipped.
- Records 0007/0012 now say what door B settles: write the decision there (porter the one public door, CUBE internal on every target).

## The truth, 2026-12-09

**Live.** `pangea`, `titan`, and the OCI `store` VM (`cube.chrisproject.org` / `porter.chrisproject.org`) run the 2026-12-09 release (`6d1ab4d1`, #1628 and #1629: a shared feed whose folder CUBE refuses now says *Permission denied* and who can fix it, in the shell and as ACCESS DENIED in ARGUS): `porter 0.14.1`, `argus 0.59.5`, `brasa 0.58.1`, `chell 5.21.0`, `calypso 0.30.1`, `stratus 0.21.1`, `cumin 3.32.0`, `salsa 4.6.1`, `chili 3.10.1`, `fond 0.7.0`, `menu 0.42.0`, `orrery 0.7.1`, `bsd-trek 0.4.2`, and `ghcr.io/harbor-medical-ai/mise-berth:latest` (run 48217999897). The store was replayed at 03:10Z to 03:13Z from a private stratus over `~/.local/state/stratus` (the published stratus under a pty, `--host-control=shell,tasks`, own `TMPDIR`, `XDG_RUNTIME_DIR`, `XDG_CACHE_HOME`; `--plan` first, then the line without it and `y` to its one question). Write this line from `package.json`, never from memory: the 2026-12-05 one named six versions that never existed.

**Berths and host access (`!<cmd>`) across the three live hosts:**
- **`pangea`** (`http://pangea:4180`, fronting `PORTER_CUBE_URL=http://ekanite.tch.harvard.edu:32223/api/v1/`): user systemd unit `~/.config/systemd/user/porter.service` + `~/.config/porter.env` running the published tree in `~/.local/share/porter-published`. `PORTER_BERTHS` is unset (`ProcessHost` in `apps/porter/src/host/processHost.ts`): each identity gets `0700` directories under `/home/rudolph/.local/state/porter/<key>/` (`/home/rudolph/.local/state` must stay `0755`, not group-writable, for `place_check`). `sessionEnv_build` (`apps/porter/src/host/sessionEnv.ts`) strips `CALYPSO_HOST_CONTROL` even though `~/.config/porter.env` lists it, so door sessions run with `--host-control` off (`!<cmd>` is refused in ARGUS, and relays to the client terminal in `chell --door`). To run with `shell,files,pipes` on `pangea`, point `PORTER_CHELL` in `~/.config/porter.env` at a 2-line `.mjs` wrapper that pushes `--host-control=shell,files,pipes`, or run `chell rudolph@http://ekanite.tch.harvard.edu:32223/api/v1/ --daemon --host-control=shell,files,pipes` directly.
- **`titan`** (`https://titan.tch.harvard.edu`, fronting `PORTER_CUBE_URL=http://ekanite.tch.harvard.edu:32223/api/v1/`): system systemd unit `/etc/systemd/system/porter.service` (`User=porter`, `/etc/porter.env`, global npm install `/usr/lib/node_modules/@fnndsc/porter`) beside `berth-launcher.service` (`PORTER_BERTHS=launcher`, socket `/run/berth-launcher/launcher.sock`, secret `/etc/porter/launcher.secret`, policy `/etc/porter/berth-policy.json` at 1 CPU / 2 GiB, 124 berths). Each user gets an isolated `mise-berth:latest` container (`mise-berth-<user>-<key>`) running as their CUBE `<uid>:<gid>` with `--host-control=shell --expose-host-control`; `!<cmd>` executes inside their personal berth container and never on `titan`'s host OS.
- **Oracle `store` VM** (`https://porter.chrisproject.org`, fronting `PORTER_CUBE_URL=https://cube.chrisproject.org/api/v1/`, OCI VM `store`, 2 vCPU / 8 GiB, boot 150 GB, data 150 GB): deployed via `chris deploy store --profile minimal --compute NERC --host cube.chrisproject.org --porter porter.chrisproject.org` (`packages/stratus/src/chris/compose.ts`). Runs containerized `porter` + `berth-launcher` (`PORTER_BERTHS=launcher`, `/srv/berth/run/launcher.sock`, `/srv/berth/launcher.secret`, `/srv/berth/policy.json` at 1 CPU / 2 GiB, holds 2 berths). `!<cmd>` executes inside the user's isolated `mise-berth` container.

**Nothing is pinned** (the operator, 2026-11-11; #1473). A deploy builds porter from npm's `latest` and pulls `ghcr.io/harbor-medical-ai/mise-berth:latest`; the launcher pulls the image before it makes a berth; `scripts/deploy.sh` runs the Berth image workflow on main after a publish and waits for it. Every deploy with a porter rebuilds it and ends open sessions. Do not propose version or digest pins.

**Berth stages 1 to 5 are built, shipped, and deployed** (`berths.adoc` §built):
- Stages 1–3: `berth-launcher`, per-berth wire `<prefix>-net-<user>` + `cube-net` (`enable_icc=false`), `--berth-cpus` / `--berth-memory` policy, and admin `GET /berths` (`HOST ACCESS` in ARGUS `ITS USERS`).
- Daemon readiness & log streaming: `calypso` writes its berth file right after connecting to CUBE and listing `/bin`, while feeds, `/PUBLIC`, `/SHARED`, groups, and the PACS query index warm behind the prompt (`warmupPending`); the launcher streams boot lines (`?follow=lines`, tokens redacted) and waits while the berth log moves (90 s silence / 240 s ceiling).
- Stages 4–5 (`packages/brasa/src/builtins/berth/`, `apps/porter/src/launcher/launcher.ts`): each person has two volumes (`<prefix>-<key>-home` at `/home/<user>` and `<prefix>-<key>-work` mounted by subpath at `/anchors` and `/outgoing`). `berth anchor <path> [name] [--refresh] [--yes]`, `berth close [--name …] [--infeed <anchor>] [--newfeed] [--force]`, `berth drop <name>`, and `berth clear` are shipped.

**The audit campaign is closed (2026-12-07, the operator's word).** The sprint (#1542–#1620) hardened fond's host writers, salsa's file verbs, porter's grants and the berth container, and those held in the round 4 audit (`~/Projects/mise-audit/claude/audit-round4.md`: about 125 findings in what the sprint did not walk, graded B / B+). #1622 closed about 20 and is live on all three hosts without a reviewer pass. What carries over is issue #1625, six items of ordinary work (passwords in `record` manifests, the berth wire's name, `exit` ending the daemon, a rejection policy for porter and calypso, removing `chefs rm` / `chefs mv` and the chili `delete` verbs, `fastify`). Everything else is residual in #1562 (two comments of 2026-12-07). No round 5, no re-grading, no reviewer campaign unless the operator asks.

## The campaign: the BLT on Oracle (opened 2026-12-09)

The operator's words: *stratus OpenShift + ChRIS on Oracle, and Orthanc: replicating the BLT we used to have on MOC, on Oracle with OpenShift. Do we need Authentik or is porter now sufficient? Reduce the smorgasbord of microservices. Then the blt-orthanc etc.*

So the target is a Trusted Domain (an OpenShift cluster with ChRIS in it) on OCI, built by stratus, that carries what the BLT on MOC/NERC carried, Orthanc first, with as few services as will do. `blt.chrisproject.org` is still a GoDaddy CNAME to NERC's `router-default.apps.shift.nerc.mghpcc.org.` (docs/howto-store-vm.adoc); the earlier plan in stratus.adoc (§order) put the BLT on a `complete`-profile **VM** with 1 TiB of data, and this campaign moves it to OpenShift: a decision to record in stratus.adoc.

**Questions to settle first, by grilling, one at a time, before any code:**
1. *What the BLT on MOC was*: its services, who used it, what of it is still running on NERC. Ask the operator; facts from the old deployment only where they can be read (the Helm values in `~/src/miniChRIS-OKD/chris/values-okd.yaml` and the `fnndsc/chris` chart are the nearest written record here).
2. *Authentik or porter.* Read before arguing: porter's door (`apps/porter/src/`, door tokens epic #925: `chell auth login` device code against CUBE) authenticates **against CUBE's own accounts**; it is a door, not an identity provider. Authentik today supplies SSO into CUBE and **owns CUBE's groups, rewritten at every login** (memory: cube-groups-from-authentik). Dropping Authentik means naming who owns accounts and groups instead (CUBE local accounts, or an OIDC provider the cluster already has, e.g. OpenShift's own OAuth). The `complete` profile already plans variants (`complete-keycloak`, `complete-ldap`), so an IdP is a profile suffix, never the base.
3. *The service list*: `complete` = `minimal` (CUBE, workers, Postgres, dragonfly, nats, pfcon) + Orthanc, pfdcm, oxidicom. No ChRIS UI ever (the UI is porter and ARGUS). Which of these the BLT needs, and which the cluster gives for free (routes, storage, auth).
4. *Orthanc's shape*: `~/src/orthanc-fnndsc` (compose, `orthanc.json` with a `CHRISLOCAL` modality) and `~/src/pl-orthanc_push`; how it is reached from outside the cluster (DICOM port 4242 is not HTTP, so a Route will not carry it).
5. *Order against D18*: the BLT needs `chris deploy <cluster>` (D18 stage 2), which needs stage 1 (the controller lift) only for its screen. Decide whether the kernel goes first.

**Settled 2026-12-09:** a foundation and the ChRIS on it are two experiences (D18's amendment, `stratus.adoc` §d18-split): the foundation controller loses its CHRIS seat; one ChRIS controller keyed by the ChRIS's name picks its target (machine, cluster, or a host on the metal) through a target contract; the kernel goes first. This answers question 5 for the BLT: `blt` is a ChRIS whose target is a cluster, and its path (record by name, `chris deploy <cluster>`) does not wait on the VM controller's lift.

**Settled 2026-12-09/10 (grill with the operator; all recorded in `stratus.adoc` §d18-split and `berths.adoc`):** (1) the BLT on MOC was the Boston-London-Toronto collaboration: CUBE + pfcon/pfdcm/oxidicom, an Orthanc with OHIF and Explorer 2 as plugins, Authentik (LDAP outpost for CUBE, OIDC proxy for Orthanc); its manifests are `FNNDSC/NERC` `blt/`; the sites used Orthanc/OHIF, the ChRIS was "unused"; NERC is down and what remains of the `blt-orthanc` bucket is unknown. (2) No Authentik: CUBE owns accounts and groups, porter is the one door, Orthanc's viewers behind a new porter route (`complete-authentik` stays a possible variant). (3) Two named profiles, `minimal` and `complete` (Orthanc with DICOMweb, Explorer 2, OHIF as plugins of its image, pfdcm, oxidicom); porter is in every ChRIS. (4) Orthanc's way in is HTTPS only through porter with a door token (`pl-orthanc_push` uploads through Orthanc's REST API; HTTPS and the token are new); C-STORE only inside the foundation. Also: berths run on a cluster under the default restricted SCC with OpenShift's UID and `fsGroup`; the journey starts from ChRIS (name, profile, where; standing foundations that fit first); a new foundation and its ChRIS deploy as one run; `chris deploy local` moves up to right after the kernel. The ChRIS controller's seats are not settled: they are decided on the real screen when it is built (a wireframe storyboard exists, https://claude.ai/artifact/KbNTb8ZAdb3MHivkuEozQH, generic by design, not the look).

**The architecture tree follows the grill** (`~/Projects/architecture-design`, HARBOR-Medical-AI/architecture-design): its Claude session writes decision records and chapters, its Codex session reviews, one PR per wave, the operator merges (memory: architecture-design-stream). Wave 1 (records 0004–0010, the deployment chapter) is merged; wave 2 (0011–0013: one run, porter in every ChRIS, `local` first) is closed and goes as a PR. The tree never names the BLT.

The Trusted Domain facts below stand.

**What is built and proven live** (`packages/stratus/src/{cluster,installer,kube,cloud/oci}`):
- `cluster new`, `plan`, `build`, `verify`, `teardown`, `protect` on OCI: Oracle's `create-cluster` stack through Resource Manager, OpenShift through Red Hat's Assisted Installer. The build is 15 steps (`BUILD_STEPS` in `cluster/steps.ts`): `compartment`, `preflight`, `cluster`, `iso`, `infra-plan`, `infra-apply`, `dns`, `manifests`, `hosts`, `run`, `postinstall`, `verify`, then `chris-deploy`, `chris-seed`, `smoke` (`kube/chris.ts`: Helm installs `fnndsc/chris`).
- `quay` was built whole by stratus on 2026-10-23 and torn down on 2026-10-25 (two passes; #1271 fixed the order hosts, infra-env, cluster). Its record is still in `~/.local/state/stratus/clusters/quay`. It is the only cluster stratus has built end to end, and that was six weeks and two refactoring passes (M-5, S-e) ago.
- `harbor` (`harbor.oci.chrisproject.org`, built by harbor-oci, 3 control-plane nodes of 8 OCPU / 24 GiB, no workers) is gone. Read on 2026-12-07 from a private stratus over copies of both record folders: the tenancy holds no cluster; harbor's compartment holds one bucket and the DNS zone and bills $0.00 an hour; `api.harbor.oci.chrisproject.org` is NXDOMAIN; `cluster verify harbor` fails nine of ten on `ENOTFOUND` (the tenth needs MANAGE). The porter session's record (`~/.local/state/porter/374fbd5fbb2c12aa/state/stratus/clusters/harbor`) adopted harbor from the tenancy on 2026-11-02 and keeps a teardown of 2026-11-03 19:13Z (3 DNS records, 3 volumes, the stack, in two seconds, so its machines were gone before that); who removed the machines, and why, is not recorded anywhere read. `~/.local/state/stratus/clusters/harbor` still carries the 2026-10-22 adoption with 15 of 15 steps done and `10 of 10 pass`, and `cluster status` draws it that way with nothing behind it: a stale record that nothing marks gone. `~/src/infra/chrisproject/harbor.mise` still declares the cluster. No OpenShift cluster and no Trusted Domain stands on OCI today.
- A scratch cluster built on the fake cloud on 2026-12-07 (`cluster new scratch`, `cluster build scratch` on the published stratus 0.21.1) ran all 15 steps after the M-5 and S-e refactors, asked twice (before its first step, before `infra-apply`), and `cluster verify` passed ten of ten. The fake proves the steps' order and nothing about a real build.

**What is missing:**
- `chris deploy <cluster>`. ChRIS reaches a cluster only as the last three build steps, so an adopted cluster can get no ChRIS, and a cluster has no CHRIS seat. `chris deploy` the line targets a VM or Docker host today.
- The controller. `apps/argus/src/features/controller/` (door `app/tdController.ts`) never had the design pass the VM controller got in #1412–#1426; it shares no code with `features/vm/` and still wears the look the operator rejected on 2026-11-02. Only mechanical refactors have touched it since.
- porter and berths in a cluster: issue #1098 (a pod per session, a controller whose role can only create berth pods), not started.
- The handoff from a built Trusted Domain to its own session, and the brand on it.

**The design is settled and nothing of it is built**: D18 in `docs/stratus.adoc` (2026-11-18). One controller for a foundation; a machine and a cluster are its declarations. Cluster gutter SPEC · OPENSHIFT · SERVICES · CHRIS · TEARDOWN; one run box with five phases (PREPARE, ASKS, MACHINES, INSTALL, VERIFY) over the 15 steps; one `chris deploy <target>` and one shared CHRIS seat. The Trusted Domain, a ChRIS with what it stands on, is the operator's unit (settled 2026-12-11, `stratus.adoc` §td-unit). Its stages, in order:
1. Lift the VM controller into a shared controller plus a VM declaration, one PR per lifted piece, nothing seen to change. Gate: pixel-identical shots of every VM seat and state on the fake cloud (clocks masked), VM smoke and unit tests unchanged, a read-only walk on the real tenancy.
2. Kernel: `chris deploy <cluster>`, `cluster build` ending at `verify`, the shared status header in `@fnndsc/menu` (a breaking change, a minor bump), proven on the fake cloud.
3. The OpenShift declaration and the OPENSHIFT seat (read-only, one VERIFY control), on the fake cloud.
4. Live: settled 2026-12-11 (`stratus.adoc` §td-unit): shared pieces are walked read-only on the store; a cluster's own are proven on the fake cloud until `chris deploy <cluster>` runs there, then one fresh cluster is built, its ChRIS deployed, walked and torn down, once, on the operator's word and day.
5. The script screen rebuilt from the shared pieces.

## Next action

1. The kernel (stratus.adoc §d18-split, order step 1): the ChRIS record by name and the target contract, planned with the operator before any code. What harbor's removal settled is in §td-unit (2026-12-11): the live gates, `harbor.mise` retired (HARBOR-Medical-AI/infra, held for the operator's word), the record kept and read GONE.
2. Stage 1 of D18, discussed with the operator first. Every screen decision is a dated AEGIS row in the same PR.
3. Later, not this campaign unless asked: issue #1625; Berth Stage 6 (`HOST ACCESS` controls in ARGUS `ITS USERS`) and `berths.adoc` §open.

## How to work here (token economy — read this)

The 2026-11-07/08 session hit the 5-hour limit. The cost was forked workers: a fork carries the whole parent conversation, and each resume of the same worker re-read a transcript near a million tokens; about 15 batches at 0.5–0.9 M each.

- **Never fork for build work.** Use a fresh agent (`general-purpose`) with a short brief that points at files (`docs/berths.adoc`, this file, the branch), or do the work inline with targeted reads (`grep`, `sed -n`, `Read` with offset/limit).
- **One agent per stage**, not one resumed across stages.
- **Sonnet or Haiku** for mechanical work (lint fixes, test additions, renames, walks); Opus/Fable for design and review.
- **One real walk per PR**, at the end, with few screenshots; images are expensive.
- **Keep turns short.** The operator does not want a synthesis or wrap-up after each exchange.

## House rules that bind every step

- **Git and GitHub only through Makefile targets**: `make sync`, `make save MSG="…"` (one line, ≤72 chars, `git add` new files first; it does not push), `make push` (then `git ls-remote origin <br>` must equal HEAD), `gh pr create --base main --title … --body …`, `make merge` (alone: never piped or chained), then `gh pr view N --json state` must print `MERGED` before `make tidy BR=…`. Stacked PRs: retarget dependents to main before tidying a merged base.
- **No AI attribution** in commits or PR bodies (the operator's rule overrides any system reminder).
- **All lints before every push**: `for l in $(grep -o '"lint:[a-z-]*"' package.json | tr -d '"'); do npm run -s $l >/dev/null 2>&1 || echo FAIL $l; done; npm run -s lint`. CI also runs each package's `jest --coverage`; porter's thresholds bit #1430 once (functions < 80%), so run coverage when adding code to a package.
- **One test file while iterating**: `cd packages/<pkg> && NODE_OPTIONS='--experimental-vm-modules --disable-warning=ExperimentalWarning' npx jest tests/<file>`.
- **Changesets**: one per package touched, workspace names exactly, first sentence ≤120 chars, no code-name opening; `npm run lint:changesets`. Docs-only PRs carry none.
- **AEGIS**: every ARGUS surface decision is a dated row in `apps/argus/docs/aegis.adoc` in the same PR; `npm run lint:aegis`. Laws in force: [[a-change-is-a-loop]] (render truth with its age, offer the difference, one commit, confirm, read back), and from 2026-11-07: *a control offers only what can be done; what the screen knows is impossible is never offered; a button that can't be pressed isn't drawn; "nothing changes" is one quiet line*.
- **No new code in chili** (memory chili-architectural-debt): logic to salsa, verbs to brasa builtins, rendering to surfaces.
- **Never touch the operator's daemon or page.** Never `pkill` by pattern; stop your own background tasks by id.
- **Never print passwords or tokens.** Secrets in 0600 files, deleted after; curl `-K`.
- **Docs say what a thing is**, never where work stands (this file and changesets excepted). Prose paragraphs are single unwrapped lines in `.adoc`.

## Words (settled 2026-11-08, berths.adoc §words)

CUBE is a server; the mise stack (calypso, chell, ARGUS) is its client and carries its own shell; porter hosts many clients at one door. A **berth** is one person's client in a container of its own; the **berth image** (`mise-berth`) is what it's made from; a person's **home** is a volume that outlives every berth. Never call a berth a bastion: "bastion" is the host that runs porter and the OCI maintenance service (`vm shell`). Note: porter's code also says "berth" for a per-identity calypso (`<porter state>/<berth key>/`); the container berth is that idea with walls.

## Ship chain (merge → publish → deploy)

```
make merge                       # alone; then:
gh pr view N --json state        # must say MERGED
sha=$(gh pr view N --json mergeCommit --jq .mergeCommit.oid)
git checkout main && make sync && make tidy BR=<branch>
# wait for THIS merge's Release run, never the latest-listed one:
id=$(gh run list --branch main --workflow Release --limit 5 --json databaseId,headSha --jq ".[]|select(.headSha==\"$sha\")|.databaseId")
gh run watch $id --exit-status
make publish                     # merges Version Packages, publishes via FNNDSC/chrisproject.org
make deploy SKIP_PUBLISH=1       # pangea + titan; sessions restart at next login
```

A publish run before the Release run opened Version Packages finds nothing and the deploy then refuses ("no package.json moved"); that happened once on 2026-11-07.

## Recipes

**The operator's live stratus session** is porter's: its records are `~/.local/state/porter/374fbd5fbb2c12aa/state/stratus` (not `~/.local/state/stratus`), its ARGUS address and token in `~/.local/state/porter/374fbd5fbb2c12aa/tmp/calypso-rudolph.attach`. To look at the operator's own screen read-only, open a headless page from that attach file (`apps/argus/tests/smoke/driver.mjs` `page_open`); press nothing that acts.

**A private stratus over the real tenancy** (read-only unless the operator asks for the act): copy the porter session's records into your own `XDG_STATE_HOME` (drop `jobs/`), own `TMPDIR`, `XDG_RUNTIME_DIR`, `HOME`; `node packages/stratus/dist/stratus.js --config /home/rudolph/.local/state/porter/creds/5547f8aaaf8cf914/oci/config`. Pressing BUILD writes the declaration to the vault before planning, even if the answer is NO: on the real store, don't press it unasked.

**Acting on the store** (on the operator's word only): a private MANAGE stratus over the operator's REAL records (`~/.local/state/stratus`, own TMPDIR/XDG_RUNTIME_DIR), driven by a pty script; the pattern was `scratchpad/store-replay/drive.py` in the 2026-11-06 session. A deploy replay reuses the kept secrets (`--admin-password-file` is read only on a first deploy). The line is the one in `~/src/infra/chrisproject/store.mise`. The driver ends when the prompt comes back after `ChRIS minimal at`, answers `[y/N]` with `y`, and never waits for output after the last prompt (the 2026-11-11 driver hung there and was stopped by its pid).

**A private stratus over the fake**: `node packages/stratus/dist/stratus.js --fake --host-control=shell,tasks` with own TMPDIR/XDG_*/HOME; `STRATUS_FAKE_TICK_MS`, `STRATUS_FAKE_APPLY_TICKS` slow the applies.

**A private tug over the fake**: `node apps/tug/dist/tug.js --fake --port <free port, never 4180/4181>` with own TMPDIR/XDG_*/HOME and `env -u CALYPSO_ELEVATION_URL` (a scratch `XDG_STATE_HOME` above all: tug's session writes the stratus records there); it prints the one-time address (never paste it anywhere); `tug` again prints a fresh one; stop it by its pid (`tug.json` in its state folder), which ends its stratus child.

**Screenshots**: `SMOKE_CHROME_BIN=$HOME/.cache/ms-playwright/chromium-1080/chrome-linux/chrome SMOKE_CHROME_FLAGS="--no-sandbox --user-data-dir=<fresh dir>"`; delete the profile after.

**A throwaway CUBE on pangea** (berth and plugin-sync walks): render the store's compose with `chris/compose.ts`, own project name, CUBE on 127.0.0.1:8100, secrets in 0600 files, `docker compose -p <name> down -v` after. Only your own containers, networks and volumes.

## Open items, for the operator

- **Two record folders on pangea**: `chris deploy store` is replayed from `~/.local/state/stratus`; the porter session's folder takes the vault's newer ChRIS record at its next VM listing (checked on a copy, 2026-11-10). The backup on `/neuro` matches `~/.local/state/stratus` as of 2026-11-11.
- **`make deploy` on pangea** installs only what the last Version Packages merge bumped, so after two releases in a row it left argus and menu one behind; installed by hand 2026-11-10. #1456 made `scripts/deploy.sh` install everything porter runs (used 2026-11-11: twelve packages, no hand fix).
- **The vault secret `mise-vm-store`** reached OCI's 30 active versions per secret, so the 2026-11-11 replay ended `NOT kept in the tenancy (The limit for this tenancy has been exceeded.)`; every deploy writes two versions. Versions 1 to 20 are scheduled for deletion (2026-11-12, the operator's word; OCI holds at most 20 pending). The 2026-12-07 replay ended the same way (`HTTP 400 LimitExceeded`), so the vault's copy is behind this host's. stratus writes a version even when nothing changed and never prunes: an issue to file.
- **Throwaway CUBE account** `mise-walk` on the store: remove it.
- **Global `chell` on pangea** is npm-linked to `~/src/mise/packages/chell`, so it follows whatever branch that checkout last built; unlinking to the published install is the operator's call.
- **FNNDSC org secret** `CHRISPROJECT_PASSWORD` and `~/.config/chrisproject/store/chris-password` hold the old `chris` password.
- **Issues**: #1421 the COMPLETE profile; #1423 ChRIS on any Docker host (the miniChRIS successor).
- **Next screen batch**: the TD controller and the script screen get the VM screens' patterns (one band, listings, one pane, plain questions, offer only what can be done); the TD gets a seat for OpenShift between its shape and ChRIS.
- **`chris user` APPLY** asks once per pending change; one question for the block needs a batch verb.
- **The infra repo's `scripts/check.mjs`** keeps its own copy of stratus's verb list; reading stratus's would stop it drifting.

## Working with the operator

Discussion first, code after; one question at a time when grilling, with a recommendation. Answer what was asked and stop: no closing synthesis, no recap, no offer. Ask before outward acts (merge, publish, deploy, anything on the store or the tenancy); "merge and publish" covers those two only. **ship** ("ship it", "ship #N"; agreed 2026-11-11) covers the named PRs merged in order with CI green, the publish, the berth image and the install on pangea, titan and the store; stop and report at the first failure; it covers no teardown, DNS, password or deletion. Verify visually and send renders (`SendUserFile`) before calling a visual slice done. Report outcomes plainly: what passed, what failed, what was skipped. Chat in caveman style (the hook says so); commits, code and PRs written normally.
