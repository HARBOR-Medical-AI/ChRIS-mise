---
'@fnndsc/argus': minor
'@fnndsc/menu': minor
'@fnndsc/stratus': minor
---

SIZE offers tiers to start from, says what each block of levers sizes, and marks Red Hat's minimum and the suggestion.

The cluster controller's SIZE opens a new cluster on STANDARD (3 control-plane nodes of 8 vCPU and 24 GiB, 3 workers of 4 vCPU and 40 GiB), its values in the levers. Pressing a tier sets the levers; moving any lever turns the tier to CUSTOM. COMPACT and BASIC, one control-plane node with one or two workers, are shown greyed until stratus builds a one-node control plane. Each tier's line gives its shape, its rate from the price list and what it holds. `cluster new` now refuses a control-plane node under 4 vCPU and 16 GiB, or a worker under 2 vCPU and 8 GiB, Red Hat's minimums, the same numbers SIZE marks.
