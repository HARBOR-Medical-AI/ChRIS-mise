---
"@fnndsc/stratus": minor
"@fnndsc/menu": minor
"@fnndsc/argus": patch
---

The discovery image copy now says how far it has come (`210 of 1,100 MB · 270 KB/s`), so a build never looks stalled.

The `iso` step reports as its bytes move: the step's detail at most every five seconds, and a log line on each twentieth of the image and at least once a minute. ARGUS draws the line on the iso tile and the count on the running BUILD pill (`BUILD · RUNNING · ISO · 210 OF 1,100 MB`), and neither reads LAST HEARD while reports arrive. A cluster's step carries the count as `progress`, and menu's activity contract says it in words (`progress_text`).
