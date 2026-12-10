### 🎁 New Features

* Added `captionItems` to `ChatToolSpec`, for the app's own items in the quiet caption row under an
  inline call, before View input. A Hoist button there takes View input's look.
* Added an optional `captionItems` to `ChatUiAnswerRenderer`, for items under every answer: the
  catalog sets them on each tool it makes, and the message list draws them in a quiet row under
  each component or document of a reply's text.
