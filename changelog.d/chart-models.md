### 🎁 New Features

* Added `ChatUiComponentSpec.rowProps`, which sets a cap of its own on the inline items of an array
  prop, in place of the catalog's `maxInlineRows`. The catalog check, the error sent to the model
  and the OpenUI Lang prompt all use the prop's cap.
* Enhanced `ChatUiComponentSpec.dataProps` to take a prop typed as an `anyOf` with a string branch,
  so that one prop takes the id of an artifact or the rows themselves. The OpenUI Lang prompt names
  such props as ones that take the rows of a `Query()` result.
