---
'@fnndsc/argus': minor
'@fnndsc/menu': minor
'@fnndsc/stratus': minor
---

An OpenShift cluster stratus builds installs in FIPS mode by default; `cluster new --fips off` turns it off before the build.

The spec carries `fips: on|off` beside `family:`, and the build's `cluster` step sets the installer's install-config override `{"fips":true}` when it is on. FIPS is set at install: once the installer has made the cluster, `cluster new` refuses another FIPS and says a change means a rebuild. A kept spec without the line, and a cluster found in the tenancy, read as FIPS off. The cluster spec model in menu carries `fips`. On the TD controller's SIZE, a pill at the end of the TIER row reads `FIPS: ON` (green) and a press turns it `FIPS: OFF` (orange) and back, BUILD's line then carrying `--fips off`; a standing cluster shows its FIPS read-only on SIZE and OVERVIEW.
