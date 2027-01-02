---
"@fnndsc/argus": minor
"@fnndsc/brasa": minor
"@fnndsc/cumin": minor
"@fnndsc/menu": minor
---

Find series by what they are called, across every study in ChRIS, and gather a cohort from the list. IMAGING STUDIES has a SERIES list beside STUDIES: type a word such as `mprage`, press GATHER on the series you want, and READ to see one in its study. On the console, `pacs series mprage` lists them, and `gather add @SER2,5` or `pacs series mprage | grep -i sag | gather add` picks from the list. The files of one series are now listed by `pacs images <folder>`.
