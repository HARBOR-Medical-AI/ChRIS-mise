---
"@fnndsc/brasa": minor
"@fnndsc/cumin": minor
"@fnndsc/salsa": minor
"@fnndsc/chili": minor
---

An administrator can make and remove groups and compute resources, and manage accounts, from the command line. `group add` and `group remove`, `compute add` and `compute remove`, and `user list`, `inspect`, `add`, `passwd` and `email` work against CUBE's own calls; a removal says what goes with it and asks first. A command CUBE has no call for (`user disable`, `enable` and `remove`, `group rename`, `compute set`) says so, says what to do meanwhile, and exits 69. `sudo` checks the line before it asks for a password.
