### 🎁 New Features

* Added `chatUiIconSpec()`, a generative UI icon over Hoist's `Icon`. Its description offers the
  model a short list of icon names, `CHAT_UI_ICON_NAMES` by default or the app's own `names`. It
  renders any icon that Hoist knows, so an app keeps an old name renderable with `Icon.register()`.
* Added `compactFallback` to `ChatUiComponentSpec`, for a small component such as the icon. Its
  fallback is then a mark with the caption on hover, not a box with a "View input" disclosure. The
  catalog's `fallback` receives it as `compact`.

### 🐞 Bug Fixes

* A click in the empty space of `ChatComposer`, such as its bar under an empty input, now focuses
  the input.

### ✨ Styles

* Set the kit's text sizes in whole pixels, as Hoist 92 does. `--xh-chat-meta-font-size` and
  `--xh-chat-code-font-size` no longer follow `--xh-font-size`, so an app that changes Hoist's text
  sizes should set them too.
* Set the chat's line height to whole 20px lines. The workspace title and generative UI table
  headers now match Hoist's panel title and grid header.
