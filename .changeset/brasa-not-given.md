---
'@fnndsc/brasa': minor
---

A script can leave a setting out: `${X:-word}` and `${X:+word}` expand as POSIX expands them, and nothing else does.

`${X:-word}` is X's value when X is set and not empty, else `word`; `${X:+word}` is `word` when X is set and not empty, else nothing. `word` may hold references of its own, such as `${HOST:+--host ${HOST}}`. Bare, an expansion of nothing leaves no operand, so an argument that was only `${X:+…}` drops out of the line, and `word` splits at its own unquoted spaces; in double quotes it is one operand, empty when nothing is there. A plain `${X}` with nothing there still refuses its line, and so does a line whose command word expands to nothing. `@param HOST =` declares a parameter empty unless given. A resolver now answers no values for a name with nothing there (unset or empty) and keeps null for a refusal of its own; `X=${Y:+word}` with Y empty sets X empty. No other parameter expansion is read: `:=`, `:?`, `#` and `%` stay text.
