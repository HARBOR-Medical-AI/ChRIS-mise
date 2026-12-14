---
'@fnndsc/stratus': minor
---

A tenant's CUBE host, certificate account and issuer are empty unless given; its deploy line carries only those given.

`tenant.mise` declares `CUBE_HOST`, `ACME_EMAIL` and `ISSUER` with empty defaults and writes each option as `${CUBE_HOST:+--cube-host ${CUBE_HOST}}`, so a play without them sends `chris deploy … --on <cluster>` with the options left out, which keeps what the ChRIS's record holds (the cluster's own host on a first deploy). `chris deploy` no longer reads the word `kept` for `--cube-host`, `--acme-email` or `--issuer`; given there, it is a value like any other.
