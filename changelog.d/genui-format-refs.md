### 💥 Breaking Changes

* The options of `fmtChatUiNumber()` are now those of a Hoist format reference, plus `compact`,
  `asHtml` and `asText`. A function `tooltip` or a `colorSpec` with style objects no longer
  compiles. See the [v4 upgrade notes](docs/upgrade-notes/v4-upgrade-notes.md).
* `fmtChatUiNumber()`, `getNumberFormatOptions()`, `ChatUiNumberFormat`, the number format
  schemas and `ChatUiNumberFormatOptions` moved from `@xh/hoist-chat-kit/desktop/cmp/genui` to the
  platform-neutral `@xh/hoist-chat-kit/genui`. Update their imports.

### 🎁 New Features

* The kit's generative UI components render numbers and table dates through Hoist's named formats.
  An app preset that replaces a built-in format, such as `number`, applies to them too.
* Added `toFormatRef()` to `@xh/hoist-chat-kit/genui`. It gives the Hoist format reference for a
  `ChatUiNumberFormat`, for a grid column or chart of the app's own that should match the chat.
* Added an `asText` option to `fmtChatUiNumber()`, for plain text in a tooltip or a label.
