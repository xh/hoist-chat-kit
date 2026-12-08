### 🎁 New Features

* Added `componentAliases` to the options of `openUiLangFormat()`, `openUiLangAdapter()` and
  `toOpenUiLibrary()`, to read more OpenUI names as a catalog component, such as the names in stored
  replies. The prompt shows only each component's own name.
* Added `sendToModel` to `ChatUiComponentSpec`. Set it to false for a component that the model
  is never told about: no prompt, tool, schema or example names it. It still parses, validates
  and renders, so stored replies that use an old component keep rendering. An OpenUI alias may
  name it.
* Added `sources` to `ChatUiComponentSpec`, for a component that lists the sources of its document,
  such as a list at the end of the answer. In a reply with no source parts, citation markers in the
  document's markdown and callout text cite those sources, also when the list comes after the
  text. Components read them as `context.sources`.
* Citation markers now read ranges, such as `[2-3]` or `[2–5]`, as each number in the range. A
  range that runs backward, or spans more than 20 numbers, stays as written.
* Added `pending` to `ChatMarkdownCitations`, for while more sources may arrive. A citation marker
  whose source has not arrived yet then shows as a muted chip of the live marker's size. The text
  does not reflow when the source arrives. The desktop chat sets it while a reply streams, for the
  reply's text and its generative UI markdown.

### 🐞 Bug Fixes

* The `markdown` and `callout` generative UI components now render with the reply's markdown
  settings, as its text does: the chat's `markdownComponents` and `markdownPlugins`, its
  `allowImages` policy, citation markers for the reply's sources, and the kit's code block and
  table.
* `toOpenUiLibrary()`, and so the OpenUI format, now throws for a component whose OpenUI name is a
  call of OpenUI Lang itself, such as `Filter` or `Query`. lang-core read each such call as its own,
  so the component never rendered. Map the name with `componentName`.

### ✨ Styles

* Added `--xh-chat-citation-pending-bg` and `--xh-chat-citation-pending-text-color` for the chip
  of a citation marker whose source has not arrived yet.
