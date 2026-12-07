### 🐞 Bug Fixes

* A click in the empty space of `ChatComposer`, such as its bar under an empty input, now focuses
  the input.

### ✨ Styles

* Set the kit's text sizes in whole pixels, as Hoist 92 does. `--xh-chat-meta-font-size` and
  `--xh-chat-code-font-size` no longer follow `--xh-font-size`, so an app that changes Hoist's text
  sizes should set them too.
* Set the chat's line height to whole 20px lines. The workspace title and generative UI table
  headers now match Hoist's panel title and grid header.
