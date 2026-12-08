### 🎁 New Features

* Added `ChatDataSource.resolveAsync()`, for an app whose tools announce no artifact. The model
  writes a reference, such as a file path, and once its reply has ended the kit asks the source
  once to turn it into an artifact in that message. The built-in table and charts by reference
  then load it as an announced artifact. Each load request now also carries the `artifact`, with
  its `metadata`. A `ChatDataLoadSpec` built by hand, as in an app's test, must add it.
* Added a `maxColumns` option to `useChatDataLoad()`, the most columns a load takes where neither
  `columns` nor the view names any. A `columns` option now leaves out columns the result lacks.
