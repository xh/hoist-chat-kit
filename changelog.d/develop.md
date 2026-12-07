### 🐞 Bug Fixes

* A click in the empty space of `ChatComposer`, such as its bar under an empty input, now focuses
  the input.

### ✨ Styles

* Set the kit's text sizes in whole pixels, each on its own, as Hoist 92 does.
  `--xh-chat-meta-font-size` is 12px in place of 11.7px, and it and `--xh-chat-code-font-size` no
  longer follow `--xh-font-size`. An app that changes Hoist's text sizes should set them too.
* Set `--xh-chat-line-height` to `calc(20 / 13)`, for 20px lines in place of 19.5px. The workspace
  title takes Hoist's panel title size and weight, and generative UI table headers take the grid
  header weight.
