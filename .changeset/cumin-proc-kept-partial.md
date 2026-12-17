---
'@fnndsc/cumin': patch
---

The /proc index is saved to disk once its feed list is read, not only when the global sweep of every job ends.

An identity that sees every feed on a CUBE of a million jobs sweeps for days, and a daemon stopped inside that had written nothing at all; a restore of the partial checkpoint walks the remaining feeds one at a time, each kept as it lands. `procCheckpointKeeping_get` says whether the index is kept, when it was last written, or what a failed write said; a failed write is pushed on the error stack instead of being swallowed.
