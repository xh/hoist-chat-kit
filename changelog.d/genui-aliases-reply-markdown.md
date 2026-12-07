### 🎁 New Features

* Added `componentAliases` to the options of `openUiLangFormat()`, `openUiLangAdapter()` and
  `toOpenUiLibrary()`, to read more OpenUI names as a catalog component, such as the names in stored
  replies. The prompt shows only each component's own name.

### 🐞 Bug Fixes

* The `markdown` and `callout` generative UI components now render with the reply's markdown
  settings, as its text does: the chat's `markdownComponents` and `markdownPlugins`, its
  `allowImages` policy, citation markers for the reply's sources, and the kit's code block and
  table.
* `toOpenUiLibrary()`, and so the OpenUI format, now throws for a component whose OpenUI name is a
  call of OpenUI Lang itself, such as `Filter` or `Query`. lang-core read each such call as its own,
  so the component never rendered. Map the name with `componentName`.
