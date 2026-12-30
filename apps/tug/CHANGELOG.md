# @fnndsc/tug

## 0.1.2

### Patch Changes

- Updated dependencies [62c4be4]
  - @fnndsc/porter@0.16.0

## 0.1.1

### Patch Changes

- c77eb47: tug is published by the release workflow through npm trusted publishing, with no token kept anywhere.
  - @fnndsc/porter@0.15.2

## 0.1.0

### Minor Changes

- a7c62e3: A new command, `tug`, opens this machine's stratus session in a browser with no ChRIS and no login screen.

  `npx @fnndsc/tug` starts porter in its stratus-only mode with tug's defaults and prints the one-time address to open; from another machine, `ssh -L 4182:localhost:4182 <host>` first. See docs/tug.adoc.

### Patch Changes

- Updated dependencies [71a8863]
- Updated dependencies [73f4b85]
- Updated dependencies [ead372f]
- Updated dependencies [fe81ebc]
- Updated dependencies [a7c62e3]
  - @fnndsc/porter@0.15.0
