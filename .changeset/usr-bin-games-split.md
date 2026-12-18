---
"@fnndsc/brasa": patch
---

Listing /usr/bin no longer repeats the games: they are in /usr/games alone, and every other command in /usr/bin. The shelf's tools (`date`, `cal`, `file`, `xxd` and the like) stay in `/usr/bin`, as on BSD; `help games` still lists the whole shelf by category.
