---
"@fnndsc/stratus": patch
---

A vault secret no longer fills up its thirty versions. Before each write stratus schedules the older versions for deletion and keeps the newest five.
