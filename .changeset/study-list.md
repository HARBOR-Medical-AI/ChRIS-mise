---
"@fnndsc/cumin": minor
"@fnndsc/menu": minor
"@fnndsc/brasa": minor
---

List the imaging studies already in ChRIS, the latest first, without asking a PACS. The command is `pacs studies`; words after it narrow the list (`pacs studies brain mr`), and `--limit` says how many to show. The first use reads the latest studies and goes on to older ones behind the prompt; after that only new arrivals are asked for. The list is kept for each person in a file only they can read.
