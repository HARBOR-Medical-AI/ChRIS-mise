---
"@fnndsc/argus": minor
"@fnndsc/brasa": minor
"@fnndsc/calypso": minor
"@fnndsc/cumin": minor
"@fnndsc/menu": minor
"@fnndsc/salsa": minor
---

A feed with a cancelled job no longer reads as finished successfully, and says how many were cancelled and why. ChRIS cancels a job itself when it cannot start it, and a feed that lost some that way read `finishedSuccessfully`. It now reads `cancelled` in `proc feeds`, `feed tree`, `expect`, the runs list and the prompt's notes. `proc stat` and `feed tree` give the count and ChRIS's reason, a waited run names it, and in ARGUS the bar over an open feed and the facts of the job do the same.
