---
"@fnndsc/brasa": minor
"@fnndsc/menu": minor
"@fnndsc/cumin": minor
"@fnndsc/salsa": minor
---

An imaging study opens in about two seconds instead of twenty or more, because ChRIS is asked about it once. `pacs study` shows a study's series and the same patient's other studies; `--look` also counts each series' images. `pacs series` lists one series' images in scrolling order. A path that may pass through links is also found faster, since its folders are asked about together, and a path among the imaging series is not asked about at all.

Reading ahead (the index of jobs, what each feed holds, older studies) now gives way while a study is being opened, and a feed read that runs out of time stops asking ChRIS instead of going on behind. `pacs studies`, `pacs study` and `pacs series` run beside other lines instead of taking turns with them, and an image of a series just listed is fetched without listing its folder again.
